import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CommandId } from '../commands.js';
import { IconCheck, IconClose, IconSearch } from '../icons.js';
import {
  QUICK_DRAW_STEPS,
  TOOL_TOUR,
  firstOpenStep,
  type GuideAction,
  type GuideContext,
} from './guide-content.js';
import {
  activeDrawAssistant,
  subscribeDrawAssistant,
  type DrawAssistResult,
} from './draw-assist.js';
import './guide.css';

export type GuideTab = 'quick' | 'tools' | 'ai';

interface Props {
  open: boolean;
  tab: GuideTab;
  onTab: (tab: GuideTab) => void;
  onClose: () => void;
  context: GuideContext;
  onRunCommand: (id: CommandId) => void;
  notify: (message: string) => void;
}

const DONE_KEY = 'groundplan.guide.quickDraw.done';
export const GUIDE_SEEN_KEY = 'groundplan.guide.seen';

function readDone(): Set<string> {
  try {
    const raw = localStorage.getItem(DONE_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/** Ring drawn over the control a step is talking about. */
function Spotlight({ selector }: { selector: string | null }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!selector) {
      setRect(null);
      return;
    }
    const measure = () => {
      const el = document.querySelector(selector);
      const next = el instanceof HTMLElement && el.offsetParent !== null ? el.getBoundingClientRect() : null;
      setRect((prev) =>
        prev && next && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height
          ? prev
          : next,
      );
    };
    measure();
    const timer = window.setInterval(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [selector]);
  if (!rect) return null;
  const pad = 4;
  return (
    <div
      className="gp-guide-spotlight"
      aria-hidden
      style={{
        left: rect.left - pad,
        top: rect.top - pad,
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
      }}
    />
  );
}

/**
 * The Guide: a docked panel with three tabs.
 *
 * - Quick draw walks through redrawing a sectioned ballroom, one tool per
 *   step, ticking steps off as the plan changes.
 * - All tools lists every tool with what it does and its shortcut; "Show"
 *   rings it on screen and "Try" picks it.
 * - Ask AI sends a plain-language request to whichever drawing assistant is
 *   registered (see draw-assist.ts).
 */
export default function GuidePanel({ open, tab, onTab, onClose, context, onRunCommand, notify }: Props) {
  const [done, setDone] = useState<Set<string>>(readDone);
  const [stepIndex, setStepIndex] = useState(() => firstOpenStep(QUICK_DRAW_STEPS, context, readDone()));
  const [spot, setSpot] = useState<string | null>(null);
  const [toolQuery, setToolQuery] = useState('');
  const stepStart = useRef<GuideContext>(context);
  const step = QUICK_DRAW_STEPS[stepIndex]!;

  useEffect(() => {
    if (open) {
      try {
        localStorage.setItem(GUIDE_SEEN_KEY, '1');
      } catch {
        /* storage unavailable: the launcher keeps its dot, nothing else */
      }
    }
  }, [open]);

  // Arriving on a step records the editor state it is measured against.
  useEffect(() => {
    stepStart.current = context;
    // Only on step change: `context` here is the value at arrival.
  }, [stepIndex]);

  const markDone = useCallback((id: string) => {
    setDone((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      try {
        localStorage.setItem(DONE_KEY, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Tick the current step as soon as the editor shows it happened, then move
  // on after a beat so the tick is seen.
  const [autoDone, setAutoDone] = useState<number | null>(null);
  useEffect(() => {
    if (!open || done.has(step.id)) return;
    if (step.done?.(context, stepStart.current)) {
      markDone(step.id);
      setAutoDone(stepIndex);
    }
  }, [open, context, step, stepIndex, done, markDone]);
  useEffect(() => {
    if (autoDone == null) return;
    const timer = window.setTimeout(() => {
      setAutoDone(null);
      setStepIndex((current) =>
        current === autoDone && current < QUICK_DRAW_STEPS.length - 1 ? current + 1 : current,
      );
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [autoDone]);

  // Spotlight follows the current step on the Quick draw tab.
  useEffect(() => {
    if (!open) setSpot(null);
    else if (tab === 'quick') setSpot(step.target ?? null);
    else setSpot(null);
  }, [open, tab, step]);

  const act = useCallback(
    (action: GuideAction | undefined) => {
      if (!action) return;
      if (action.kind === 'command') {
        onRunCommand(action.id);
        return;
      }
      const el = document.querySelector(action.selector);
      if (el instanceof HTMLButtonElement && !el.disabled) el.click();
      else if (el instanceof HTMLButtonElement) notify('That tool is not available yet. Open a plan with a room first.');
      else notify('Open a plan first, then try again.');
    },
    [onRunCommand, notify],
  );

  if (!open) return null;

  const doneCount = QUICK_DRAW_STEPS.filter((s) => done.has(s.id)).length;

  return (
    <>
      <Spotlight selector={spot} />
      <aside
        className="gp-guide"
        role="complementary"
        aria-label="Guide"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <header className="gp-guide-head">
          <strong>Guide</strong>
          <div className="gp-guide-tabs" role="tablist" aria-label="Guide sections">
            {(
              [
                ['quick', 'Quick draw'],
                ['tools', 'All tools'],
                ['ai', 'Ask AI'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={tab === id ? 'is-on' : ''}
                onClick={() => onTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="gp-guide-close" aria-label="Close guide" onClick={onClose}>
            <IconClose size={14} />
          </button>
        </header>

        {tab === 'quick' && (
          <div className="gp-guide-body">
            <p className="gp-guide-intro">
              Redraw a sectioned ballroom in {QUICK_DRAW_STEPS.length} steps: room, airwalls, doors, labels,
              fixtures, dimensions, print.
            </p>
            <div className="gp-guide-progress" aria-label={`${doneCount} of ${QUICK_DRAW_STEPS.length} steps done`}>
              <span style={{ width: `${(doneCount / QUICK_DRAW_STEPS.length) * 100}%` }} />
            </div>
            <ol className="gp-guide-steps">
              {QUICK_DRAW_STEPS.map((s, i) => {
                const current = i === stepIndex;
                const isDone = done.has(s.id);
                return (
                  <li key={s.id} className={`${current ? 'is-current' : ''}${isDone ? ' is-done' : ''}`}>
                    <button
                      type="button"
                      className="gp-guide-step-head"
                      aria-expanded={current}
                      onClick={() => setStepIndex(i)}
                    >
                      <span className="gp-guide-step-num" aria-hidden>
                        {isDone ? <IconCheck size={12} /> : i + 1}
                      </span>
                      <span className="gp-guide-step-title">{s.title}</span>
                      {s.shortcut && <kbd>{s.shortcut}</kbd>}
                    </button>
                    {current && (
                      <div className="gp-guide-step-body">
                        <p>{s.body}</p>
                        {s.tips && (
                          <ul>
                            {s.tips.map((tip) => (
                              <li key={tip}>{tip}</li>
                            ))}
                          </ul>
                        )}
                        <div className="gp-guide-actions">
                          {s.action && (
                            <button type="button" className="gp-guide-primary" onClick={() => act(s.action)}>
                              {s.actionLabel ?? 'Show me'}
                            </button>
                          )}
                          {isDone ? null : (
                            <button type="button" onClick={() => markDone(s.id)}>
                              Mark done
                            </button>
                          )}
                          <span className="gp-guide-spacer" />
                          <button type="button" disabled={i === 0} onClick={() => setStepIndex(i - 1)}>
                            Back
                          </button>
                          <button
                            type="button"
                            disabled={i === QUICK_DRAW_STEPS.length - 1}
                            onClick={() => setStepIndex(i + 1)}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            <footer className="gp-guide-foot">
              <button type="button" onClick={() => onTab('ai')}>
                Rather not draw it yourself? Ask AI to start it →
              </button>
              {doneCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDone(new Set());
                    setStepIndex(0);
                    try {
                      localStorage.removeItem(DONE_KEY);
                    } catch {
                      /* ignore */
                    }
                  }}
                >
                  Start over
                </button>
              )}
            </footer>
          </div>
        )}

        {tab === 'tools' && (
          <ToolTour
            query={toolQuery}
            onQuery={setToolQuery}
            onShow={(selector) => setSpot(selector)}
            onTry={act}
          />
        )}

        {tab === 'ai' && <AskAi context={context} onRunCommand={onRunCommand} notify={notify} />}
      </aside>
    </>
  );
}

function ToolTour({
  query,
  onQuery,
  onShow,
  onTry,
}: {
  query: string;
  onQuery: (q: string) => void;
  onShow: (selector: string | null) => void;
  onTry: (action: GuideAction | undefined) => void;
}) {
  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      TOOL_TOUR.map((group) => ({
        ...group,
        tools: q
          ? group.tools.filter((t) => `${t.name} ${t.what}`.toLowerCase().includes(q))
          : group.tools,
      })).filter((group) => group.tools.length),
    [q],
  );
  return (
    <div className="gp-guide-body">
      <label className="gp-guide-search">
        <IconSearch size={13} />
        <input
          aria-label="Find a tool"
          placeholder="Find a tool: door, circle, measure…"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      {groups.map((group) => (
        <section key={group.id} className="gp-guide-group">
          <h3>{group.title}</h3>
          <p>{group.blurb}</p>
          <ul>
            {group.tools.map((tool) => (
              <li
                key={tool.id}
                onMouseEnter={() => onShow(tool.target ?? null)}
                onMouseLeave={() => onShow(null)}
                onFocus={() => onShow(tool.target ?? null)}
              >
                <div>
                  <strong>{tool.name}</strong>
                  {tool.shortcut && <kbd>{tool.shortcut}</kbd>}
                  <small>{tool.what}</small>
                </div>
                {tool.action && (
                  <button type="button" onClick={() => onTry(tool.action)} aria-label={`Try ${tool.name}`}>
                    Try
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!groups.length && <p className="gp-guide-empty">No tool matches “{query}”. Try ⌘K to search every command.</p>}
    </div>
  );
}

const EXAMPLES = [
  'Dimension the room',
  'Seating for 200 guests in rounds',
  'Build a stage on the short wall',
  'Add a double door',
];

interface AiTurn {
  prompt: string;
  result?: DrawAssistResult;
  pending?: boolean;
}

function AskAi({
  context,
  onRunCommand,
  notify,
}: {
  context: GuideContext;
  onRunCommand: (id: CommandId) => void;
  notify: (message: string) => void;
}) {
  const assistant = useSyncExternalStore(subscribeDrawAssistant, activeDrawAssistant);
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<AiTurn[]>([]);
  const busy = turns.some((t) => t.pending);

  const send = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    setPrompt('');
    setTurns((prev) => [...prev, { prompt: clean, pending: true }]);
    let result: DrawAssistResult;
    try {
      result = await assistant.draw(
        { prompt: clean, context, source: 'guide' },
        { runCommand: onRunCommand, notify },
      );
    } catch (error) {
      result = { ok: false, summary: error instanceof Error ? error.message : String(error) };
    }
    setTurns((prev) => prev.map((t) => (t.pending && t.prompt === clean ? { prompt: clean, result } : t)));
  };

  return (
    <div className="gp-guide-body gp-guide-ai">
      <p className="gp-guide-intro">
        Describe what you want on the plan and VenueDraft will start it for you. You can undo anything with ⌘Z.
      </p>
      <p className="gp-guide-ai-who">
        {assistant.ai ? (
          <>Using <strong>{assistant.label}</strong></>
        ) : (
          <>
            Use an AI you already have: turn on <strong>AI assistants</strong> in Settings, paste the setup into
            Claude, ChatGPT or Cursor, then ask it to draw. It edits this window live and ⌘Z undoes it. Here,{' '}
            <strong>{assistant.label}</strong> handles simple requests with VenueDraft's own automation.{' '}
            <button type="button" className="gp-guide-link" onClick={() => onRunCommand('settings.open')}>
              Open Settings
            </button>
          </>
        )}
      </p>
      <div className="gp-guide-chips">
        {EXAMPLES.map((example) => (
          <button key={example} type="button" disabled={busy} onClick={() => void send(example)}>
            {example}
          </button>
        ))}
      </div>
      <ol className="gp-guide-ai-log" aria-live="polite">
        {turns.map((turn, i) => (
          <li key={`${i}-${turn.prompt}`}>
            <p className="gp-guide-ai-prompt">{turn.prompt}</p>
            {turn.pending ? (
              <p className="gp-guide-ai-pending">Working…</p>
            ) : (
              <>
                <p className={turn.result?.ok ? 'gp-guide-ai-ok' : 'gp-guide-ai-miss'}>{turn.result?.summary}</p>
                {turn.result?.next?.length ? (
                  <ul>
                    {turn.result.next.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </li>
        ))}
      </ol>
      <form
        className="gp-guide-ai-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send(prompt);
        }}
      >
        <textarea
          aria-label="Describe what to draw"
          placeholder={
            assistant.ai ? 'e.g. Split the ballroom into sections A to H with airwalls' : 'e.g. Seating for 150 guests in rounds'
          }
          value={prompt}
          rows={3}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(prompt);
            }
          }}
        />
        <button type="submit" className="gp-guide-primary" disabled={busy || !prompt.trim()}>
          Draw it
        </button>
      </form>
    </div>
  );
}
