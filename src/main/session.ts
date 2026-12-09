/**
 * The open document and its edit history.
 *
 * Parsing and editing stay in the main process: the renderer never sees the
 * object graph, only the flattened scene and the results of the edits it asks
 * for. That keeps the byte-level model in one place and means a bug in the UI
 * cannot corrupt a file.
 *
 * Undo is snapshot-based. Re-serializing a plan takes a few milliseconds and
 * reproduces it exactly, so the simplest correct history is a stack of archive
 * bodies — no need to invert each operation.
 */

import { loadBuffer, type LoadedFile } from '../format/index.js';
import { walk, type RVDocument } from '../format/rv.js';
import { buildScene, type Scene } from '../format/scene.js';
import { serializeArchive, roundTrip, packContainer, packFreshContainer } from '../format/write.js';
import { indexDocument, type DocumentIndex } from '../format/edit.js';
import { createHash } from 'node:crypto';

const MAX_HISTORY = 100;
/** Prevent a large plan from multiplying into gigabytes of undo snapshots. */
const MAX_HISTORY_BYTES = 256 * 1024 * 1024;

/**
 * One undo/redo entry: the archive body plus the object ids it had.
 *
 * Parsing numbers objects in file order, so re-parsing a snapshot used to hand
 * out different ids than the ones the renderer (and its selection) knew. After
 * an undo, or the silent rollback of a refused edit, a selection could point
 * at nothing ("object no longer exists" on a group move) or, worse, at a
 * different object. Keeping the ids beside the bytes lets a restore put them
 * back exactly.
 */
interface Snapshot {
  body: Buffer;
  /** Node ids in `walk` order. */
  ids: number[];
  /** Node classes in `walk` order, to prove the re-parse lines up. */
  classes: string[];
  nextId: number;
  /**
   * Everything else the edit changed that lives beside the archive: the room
   * model, seating and stage records, grouped and stacked items, dimension
   * links. Opaque here; the owner of that state captures and restores it.
   *
   * Undo used to rewind only the drawing. Undoing a room corner put the walls
   * back while the Room panel kept the moved corner, so the next room edit
   * brought the undone change straight back; undoing after Group undid the
   * edit before it instead.
   */
  side?: unknown;
}

/** Lets the owner of side state (index.ts) ride along with every undo entry. */
export interface SideStateHooks {
  capture(): unknown;
  restore(state: unknown): void;
}

function captureIds(doc: RVDocument): Pick<Snapshot, 'ids' | 'classes' | 'nextId'> {
  const ids: number[] = [];
  const classes: string[] = [];
  for (const node of walk(doc)) {
    ids.push(node.id);
    classes.push(node.cls);
  }
  return { ids, classes, nextId: doc.nextId };
}

/**
 * Puts a snapshot's ids back onto a freshly parsed copy of it. Returns false
 * (leaving parse-order ids) if the trees do not line up node for node.
 */
export function reapplyIds(doc: RVDocument, snapshot: Pick<Snapshot, 'ids' | 'classes' | 'nextId'>): boolean {
  const nodes = [...walk(doc)];
  if (nodes.length !== snapshot.ids.length) return false;
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]!.cls !== snapshot.classes[i]) return false;
  }
  let maxId = 0;
  for (let i = 0; i < nodes.length; i++) {
    const id = snapshot.ids[i]!;
    nodes[i]!.id = id;
    if (id > maxId) maxId = id;
  }
  doc.nextId = Math.max(snapshot.nextId, maxId + 1, doc.nextId);
  return true;
}

function digest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export class Session {
  loaded!: LoadedFile;
  index!: DocumentIndex;
  scene!: Scene;
  /** Monotonic in-process revision for stale derived views. */
  revision = 0;
  /** True when this document was restored from the crash journal. */
  recovered = false;
  /** True when the file reproduces itself byte for byte, so it is safe to save. */
  editable = false;

  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  /**
   * Redo is only cleared when an edit commits. Keeping a snapshot while an
   * edit is in flight means a rejected/no-op edit can restore redo exactly.
   */
  private redoBeforeCheckpoint: Snapshot[] | null = null;
  /** Set by the app so side state is captured and restored with the archive. */
  sideState: SideStateHooks | null = null;
  /** The body as it was last written to disk, which is what "saved" means. */
  private savedBody!: Buffer;
  /** Hash of the complete file last read or written by this session. */
  private savedFileDigest: string | null;
  /** Serializing is a few milliseconds; only redo it when something changed. */
  private cachedBody: Buffer | null = null;

  constructor(
    public path: string,
    /** The file exactly as it was read, used to repack the container. */
    private readonly originalFile: Buffer,
  ) {
    this.adopt(loadBuffer(originalFile, path));
    this.editable = roundTrip(this.loaded.document).identical;
    this.savedBody = this.body();
    this.savedFileDigest = digest(originalFile);
  }

  /**
   * Whether the document differs from the file on disk.
   *
   * Compared against the bytes last written rather than inferred from the depth
   * of the undo stack. The stack emptying is not the same question: undoing
   * after a save walks away from what is on disk, and past the history limit
   * the oldest snapshot is dropped, so an empty stack no longer means the
   * document is back where it started. Both used to report "no unsaved
   * changes" over a file that did not match.
   */
  private dirtyFlag: boolean | null = null;

  /**
   * True when the live archive differs from what was last opened or saved.
   *
   * After a successful edit we mark dirty without re-serializing the whole
   * plan on every status-bar tick; undo/redo clear the flag so the next read
   * compares bodies once.
   */
  get dirty(): boolean {
    if (this.dirtyFlag != null) return this.dirtyFlag;
    this.dirtyFlag = !this.body().equals(this.savedBody);
    return this.dirtyFlag;
  }

  private adopt(loaded: LoadedFile): void {
    this.cachedBody = null;
    this.dirtyFlag = null;
    this.loaded = loaded;
    this.index = indexDocument(loaded.document);
    this.scene = buildScene(loaded.document);
  }

  /** Current archive body, reflecting any edits. */
  body(): Buffer {
    if (!this.cachedBody) this.cachedBody = serializeArchive(this.loaded.document);
    return this.cachedBody;
  }

  /** A complete file, ready to write. */
  file(): Buffer {
    // Repaired opens came from a carved/damaged compound — do not re-parse it.
    if (this.loaded.repaired) return packFreshContainer(this.body());
    return packContainer(this.originalFile, this.body());
  }

  /**
   * Archive body last known to match disk (or the open revision).
   * Companion fingerprints must use this when the session is dirty so a
   * sidecar never claims freshness against bytes that never reached disk.
   */
  savedArchiveBody(): Buffer {
    return this.savedBody;
  }

  /**
   * Replaces the whole document with a saved snapshot.
   *
   * Used by version restore. The caller checkpoints first, so this lands on the
   * undo stack like any other edit — restoring last week's layout must itself
   * be undoable, or the feature is a trap.
   *
   * Returns false rather than throwing when the snapshot will not parse: a
   * corrupted version file should report itself, not take the session down.
   */
  restoreFrom(file: Buffer): boolean {
    try {
      const loaded = loadBuffer(file, this.path);
      this.adopt(loaded);
      this.dirtyFlag = true;
      this.revision++;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Draws the plan again from the shape libraries now loaded.
   *
   * Not an edit: the file is unchanged, so nothing goes on the undo stack and
   * the plan is not marked unsaved. The revision moves so panels that key off
   * it read the new drawing.
   */
  redraw(): void {
    this.scene = buildScene(this.loaded.document);
    this.revision++;
  }

  /** Call before mutating, so the change can be undone. */
  checkpoint(): void {
    if (this.redoBeforeCheckpoint) {
      throw new Error('an edit transaction is already active');
    }
    this.redoBeforeCheckpoint = [...this.redoStack];
    this.undoStack.push(this.snapshot());
    this.trimHistory();
  }

  private snapshot(): Snapshot {
    return {
      body: this.body(),
      ...captureIds(this.loaded.document),
      ...(this.sideState ? { side: this.sideState.capture() } : {}),
    };
  }

  /**
   * Call after mutating, to commit the edit and refresh the derived scene.
   *
   * `bodyChanged: false` is for edits that only touched side state (grouping,
   * an elevation): they still take an undo step, but must not call the plan
   * unsaved when the drawing is byte for byte what is on disk.
   */
  refresh(options?: { bodyChanged?: boolean }): void {
    if (this.redoBeforeCheckpoint) {
      this.redoStack.length = 0;
      this.redoBeforeCheckpoint = null;
    }
    this.cachedBody = null;
    this.dirtyFlag = options?.bodyChanged === false ? null : true;
    this.index = indexDocument(this.loaded.document);
    this.scene = buildScene(this.loaded.document);
    this.revision++;
    this.trimHistory();
  }

  private restore(snapshot: Snapshot): void {
    const packed = this.loaded.repaired
      ? packFreshContainer(snapshot.body)
      : packContainer(this.originalFile, snapshot.body);
    const loaded = loadBuffer(packed, this.path);
    reapplyIds(loaded.document, snapshot);
    this.adopt(loaded);
    this.dirtyFlag = null;
    if (this.sideState && snapshot.side !== undefined) this.sideState.restore(snapshot.side);
    this.revision++;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    if (this.redoBeforeCheckpoint) return false;
    const previous = this.undoStack.pop();
    if (!previous) return false;
    this.redoStack.push(this.snapshot());
    this.restore(previous);
    this.trimHistory();
    return true;
  }

  redo(): boolean {
    if (this.redoBeforeCheckpoint) return false;
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.snapshot());
    this.restore(next);
    this.trimHistory();
    return true;
  }

  /**
   * Undoes the most recent checkpoint without offering it as a redo.
   *
   * For edits that failed or changed nothing. Using `undo()` for that put the
   * half-applied state on the redo stack, so Redo could apply a change the app
   * had just refused.
   */
  rollback(): boolean {
    const previous = this.undoStack.pop();
    if (!previous) return false;
    this.restore(previous);
    if (this.redoBeforeCheckpoint) {
      this.redoStack = this.redoBeforeCheckpoint;
      this.redoBeforeCheckpoint = null;
    }
    return true;
  }

  /** True only when the current on-disk file is the revision we opened/saved. */
  matchesSavedFile(bytes: Buffer): boolean {
    return this.savedFileDigest !== null && digest(bytes) === this.savedFileDigest;
  }

  /** Digest of the disk revision this session may safely replace. */
  get savedFileHash(): string | undefined {
    return this.savedFileDigest ?? undefined;
  }

  /** Marks journal bytes as unsaved work against the disk revision at the crash. */
  markRecovered(expectedDiskDigest?: string): void {
    this.recovered = true;
    this.savedBody = Buffer.alloc(0);
    this.dirtyFlag = true;
    this.savedFileDigest =
      expectedDiskDigest && /^[a-f0-9]{64}$/i.test(expectedDiskDigest)
        ? expectedDiskDigest.toLowerCase()
        : null;
  }

  /**
   * Marks the exact snapshot that reached disk.
   *
   * An edit can arrive while an atomic write is in progress. Recording the
   * current body here would incorrectly call that newer, unwritten edit clean.
   * Clear the dirty cache so the next read compares the live archive to the
   * bytes that were actually written.
   */
  markSaved(completeFile = this.file(), archiveBody = this.body()): void {
    this.savedBody = archiveBody;
    this.savedFileDigest = digest(completeFile);
    this.recovered = false;
    this.dirtyFlag = null;
  }

  private trimHistory(): void {
    while (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    while (this.redoStack.length > MAX_HISTORY) this.redoStack.shift();

    const bytes = () =>
      this.undoStack.reduce((total, entry) => total + entry.body.byteLength + entry.ids.length * 16, 0) +
      this.redoStack.reduce((total, entry) => total + entry.body.byteLength + entry.ids.length * 16, 0);
    // Keep the newest undo/redo state even when one very large plan exceeds
    // the normal budget; discard older snapshots first.
    while (bytes() > MAX_HISTORY_BYTES && this.undoStack.length + this.redoStack.length > 1) {
      if (this.undoStack.length > 1) this.undoStack.shift();
      else if (this.redoStack.length > 1) this.redoStack.shift();
      else if (this.undoStack.length && this.redoStack.length) this.undoStack.shift();
    }
  }
}
