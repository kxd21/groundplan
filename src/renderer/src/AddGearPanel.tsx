import {
  IconExport,
  IconFit,
  IconFolder,
  IconPlus,
  IconClose,
} from "./icons.js";

/**
 * One place that says how gear gets into the inventory and which files work.
 *
 * Every way in used to be its own toolbar button ("Upload…", "Import pack…",
 * "Import symbols…"), and the accepted file types were only in a tooltip, so
 * nobody could tell a DXF from a pack folder without trying. This lays the
 * routes out side by side, each with the file types it takes.
 */

export interface GearFileType {
  label: string;
  extensions: string[];
  detail: string;
}

/** What "Choose files…" accepts. Keep in step with the inventory:import dialog filters. */
export const GEAR_FILE_TYPES: GearFileType[] = [
  {
    label: "Pull sheet or gear list",
    extensions: ["pdf"],
    detail: "Each line item on the sheet becomes an inventory item.",
  },
  {
    label: "Spreadsheet",
    extensions: ["csv"],
    detail:
      "One item per row: a name column, plus department and quantity columns if you have them.",
  },
  {
    label: "Vectorworks Spotlight inventory",
    extensions: ["xml"],
    detail: "Exported from Spotlight’s equipment inventory.",
  },
  {
    label: "CAD symbol library",
    extensions: ["dxf"],
    detail:
      "Vectorworks or AutoCAD symbols, saved as ASCII DXF. Save a DWG as DXF first.",
  },
  {
    label: "Room Viewer shape library",
    extensions: ["add", "stk", "lib"],
    detail: "Every shape in the library, drawn exactly as Room Viewer drew it.",
  },
  {
    label: "Room Viewer plan or shape",
    extensions: ["rv4", "rs4", "se4"],
    detail: "Adds the gear placed in the plan.",
  },
];

interface Props {
  busy: boolean;
  onUpload: () => void;
  onHarvest: () => void;
  onImportPack: () => void;
  onAddItem: () => void;
  onClose?: () => void;
}

export default function AddGearPanel({
  busy,
  onUpload,
  onHarvest,
  onImportPack,
  onAddItem,
  onClose,
}: Props) {
  return (
    <section className="add-gear" aria-labelledby="add-gear-title">
      <header className="add-gear-head">
        <h2 id="add-gear-title">Add gear to your inventory</h2>
        <p>
          Everything you add can be placed on a plan, then moved, rotated and
          resized like any other object.
        </p>
        {onClose && (
          <button
            className="add-gear-close"
            onClick={onClose}
            aria-label="Close add gear"
          >
            <IconClose size={13} />
          </button>
        )}
      </header>

      <div className="add-gear-routes">
        <div className="add-gear-route add-gear-route-main">
          <div className="add-gear-route-head">
            <h3>Upload files</h3>
            <button className="btn-primary" onClick={onUpload} disabled={busy}>
              <IconExport size={13} />
              Choose files…
            </button>
          </div>
          <p className="add-gear-hint">
            You can pick several files at once, of any of these types.
          </p>
          <ul className="add-gear-types">
            {GEAR_FILE_TYPES.map((type) => (
              <li key={type.label}>
                <span className="add-gear-type-label">{type.label}</span>
                <span className="add-gear-exts">
                  {type.extensions.map((ext) => (
                    <code key={ext}>.{ext}</code>
                  ))}
                </span>
                <span className="add-gear-type-detail">{type.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="add-gear-route">
          <h3>Take symbols from your plans</h3>
          <p>
            Pick a folder of Room Viewer plans (.rv4, .rs4, .se4). The shapes
            drawn in them are added as plan symbols.
          </p>
          <button className="btn-outline" onClick={onHarvest} disabled={busy}>
            <IconFit size={13} />
            Choose a folder of plans…
          </button>
        </div>

        <div className="add-gear-route">
          <h3>Import a pack from another computer</h3>
          <p>
            A folder made with Export pack on another Groundplan install, from a
            USB drive or shared folder.
          </p>
          <button
            className="btn-outline"
            onClick={onImportPack}
            disabled={busy}
          >
            <IconFolder size={13} />
            Choose a pack folder…
          </button>
        </div>

        <div className="add-gear-route">
          <h3>Add one item by hand</h3>
          <p>Type a name, then set its size and shape in the item editor.</p>
          <button className="btn-outline" onClick={onAddItem} disabled={busy}>
            <IconPlus size={13} />
            Add an item
          </button>
        </div>
      </div>
    </section>
  );
}
