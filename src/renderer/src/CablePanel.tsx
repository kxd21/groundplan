/**
 * Cable mode: the patch list, docked under the plan.
 *
 * One row per cable, in the columns crews already use (H2R Gear's Patches
 * export): type, label, length, from item and output, to item and input. Each
 * row says what the plan makes of it: which placed gear the ends landed on,
 * how long the cable has to be, and the stock cable that goes on the pull
 * sheet. Typing a length always wins over the plan's estimate.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  PATCH_TYPES,
  canonicalType,
  deviceKey,
  formatFeet,
  newPatchId,
  parseLengthFt,
  patchColor,
  patchDevices,
  type PatchCable,
  type PatchDevice,
  type PatchList,
} from '../../format/patch.js';
import { suggestPorts } from '../../format/patch-ports.js';
import type { PatchReport, PatchRow } from '../../main/plan-model.js';
import { IconClose, IconPlus, IconTrash } from './icons.js';
import { Select } from './ui/Select.js';

const api = window.groundplan;

type Tab = 'patch' | 'pull' | 'devices';

interface Props {
  report: PatchReport | null;
  editable: boolean;
  activeId: string | null;
  onActive: (id: string | null, row: PatchRow | null) => void;
  onReport: (report: PatchReport) => void;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
  onExportPullSheet: () => void;
  onClose: () => void;
}

const SOURCE_TEXT: Record<PatchRow['source'], string> = {
  typed: 'Typed',
  run: 'Cable run',
  plan: 'From plan',
  unknown: 'Not on plan',
};

/** A text cell that commits on Enter or blur, and keeps its text while typing. */
function Cell(props: {
  value: string;
  onCommit: (value: string) => void;
  list?: string;
  label: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  const commit = () => {
    if (text !== props.value) props.onCommit(text);
  };
  return (
    <input
      className={`cable-cell${props.className ? ` ${props.className}` : ''}`}
      value={text}
      list={props.list}
      aria-label={props.label}
      placeholder={props.placeholder}
      disabled={props.disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit();
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setText(props.value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function CablePanel(props: Props) {
  const { report, editable } = props;
  const [tab, setTab] = useState<Tab>('patch');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);

  const cables = report?.cables ?? [];
  const rows = useMemo(() => new Map((report?.rows ?? []).map((r) => [r.id, r] as const)), [report]);
  const list: PatchList = useMemo(() => ({ cables, devices: report?.devices ?? [] }), [cables, report?.devices]);
  const devices = useMemo(() => patchDevices(list), [list]);

  // Device names to offer: the patch list's own, then what is on the plan.
  const deviceNames = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const name of [...devices.map((d) => d.name), ...(report?.planNames ?? [])]) {
      const k = deviceKey(name);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(name);
    }
    return out;
  }, [devices, report?.planNames]);

  // Ports per device: suggestions for that model plus what the list already uses.
  const portLists = useMemo(() => {
    const map = new Map<string, { id: string; inputs: string[]; outputs: string[] }>();
    let n = 0;
    for (const name of deviceNames) {
      const learned = devices.find((d) => deviceKey(d.name) === deviceKey(name));
      const suggested = suggestPorts(name);
      map.set(deviceKey(name), {
        id: `cable-ports-${n++}`,
        inputs: [...new Set([...(learned?.inputs ?? []), ...suggested.inputs])],
        outputs: [...new Set([...(learned?.outputs ?? []), ...suggested.outputs])],
      });
    }
    return map;
  }, [deviceNames, devices]);

  const save = async (next: PatchList, message?: string): Promise<boolean> => {
    setBusy(true);
    try {
      const reply = await api.setPatches(next);
      if (!reply.ok || !reply.report) {
        props.onError(reply.reason ?? 'Could not change the patch list');
        return false;
      }
      props.onReport(reply.report);
      if (message) props.onStatus(message);
      return true;
    } finally {
      setBusy(false);
    }
  };

  const update = (id: string, change: (cable: PatchCable) => PatchCable) =>
    void save({ ...list, cables: cables.map((c) => (c.id === id ? change(structuredClone(c)) : c)) });

  const addCable = async () => {
    const last = cables[cables.length - 1];
    const cable: PatchCable = {
      id: newPatchId(),
      type: last?.type ?? 'SDI',
      from: { item: '', port: '' },
      to: { item: '', port: '' },
    };
    if (await save({ ...list, cables: [...cables, cable] })) {
      props.onActive(cable.id, null);
      setTab('patch');
      setQuery('');
      requestAnimationFrame(() => {
        const el = tableRef.current?.querySelector<HTMLInputElement>(`[data-row="${cable.id}"] input[aria-label="From item"]`);
        el?.focus();
      });
    }
  };

  const importCsv = async () => {
    setBusy(true);
    try {
      const reply = await api.importPatches({ mode: 'add' });
      if (reply.cancelled) return;
      if (!reply.ok || !reply.report) {
        props.onError(reply.reason ?? 'Could not read that patch list');
        return;
      }
      props.onReport(reply.report);
      props.onStatus(
        `Imported ${reply.imported} cable${reply.imported === 1 ? '' : 's'}` +
          (reply.warnings?.length ? ` · ${reply.warnings.length} note${reply.warnings.length === 1 ? '' : 's'}` : ''),
      );
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    const reply = await api.exportPatches();
    if (reply.cancelled) return;
    if (reply.ok) props.onStatus(`Exported ${reply.path?.split(/[\\/]/).pop() ?? 'patch list'}`);
    else props.onError(reply.reason ?? 'Could not export the patch list');
  };

  const setDevice = (name: string, change: (d: PatchDevice) => PatchDevice) => {
    const k = deviceKey(name);
    const current = (report?.devices ?? []).find((d) => deviceKey(d.name) === k) ?? { name };
    const next = change({ ...current });
    const clean: PatchDevice = {
      name: next.name,
      ...(next.planName ? { planName: next.planName } : {}),
      ...(next.zone ? { zone: next.zone } : {}),
      ...(next.inputs?.length ? { inputs: next.inputs } : {}),
      ...(next.outputs?.length ? { outputs: next.outputs } : {}),
    };
    const others = (report?.devices ?? []).filter((d) => deviceKey(d.name) !== k);
    const keep = clean.planName || clean.zone || clean.inputs || clean.outputs;
    void save({ ...list, devices: keep ? [...others, clean] : others });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cables;
    return cables.filter((c) =>
      [c.type, c.label ?? '', c.from.item, c.from.port, c.to.item, c.to.port, rows.get(c.id)?.pullName ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [cables, query, rows]);

  const totals = useMemo(() => {
    const byType = new Map<string, number>();
    for (const c of cables) byType.set(c.type, (byType.get(c.type) ?? 0) + 1);
    return [...byType.entries()];
  }, [cables]);
  const notOnPlan = (report?.rows ?? []).filter((r) => r.source === 'unknown').length;
  const pullTotal = (report?.pull ?? []).reduce((n, l) => n + l.count, 0);

  return (
    <section className="cable-dock" aria-label="Cable mode">
      <header className="cable-dock-head">
        <div className="cable-dock-title">
          <h2>Cables</h2>
          <p className="cable-dock-summary">
            {cables.length ? (
              <>
                {cables.length} cable{cables.length === 1 ? '' : 's'}
                {totals.map(([type, n]) => (
                  <span key={type} className="cable-type-count">
                    <i style={{ background: patchColor(type) }} aria-hidden />
                    {n} {type}
                  </span>
                ))}
                {notOnPlan > 0 && <span className="cable-dock-warn">{notOnPlan} not on the plan</span>}
              </>
            ) : (
              'Add cables or import a patch list. Lengths come from where the gear sits.'
            )}
          </p>
        </div>
        <div className="ds-tabs cable-dock-tabs" role="tablist" aria-label="Cable views">
          {(
            [
              ['patch', 'Patch list'],
              ['pull', 'Pull list'],
              ['devices', 'Devices'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="cable-dock-actions">
          {tab === 'patch' && cables.length > 8 && (
            <input
              className="cable-dock-search"
              type="search"
              value={query}
              placeholder="Filter"
              aria-label="Filter cables"
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <button type="button" className="btn-outline" disabled={!editable || busy} onClick={() => void importCsv()}>
            Import CSV
          </button>
          <button type="button" className="btn-outline" disabled={!cables.length} onClick={() => void exportCsv()}>
            Export CSV
          </button>
          {tab === 'pull' ? (
            <button type="button" className="btn-solid" onClick={props.onExportPullSheet}>
              Export pull sheet
            </button>
          ) : (
            <button type="button" className="btn-solid" disabled={!editable || busy} onClick={() => void addCable()}>
              <IconPlus size={14} />
              Add cable
            </button>
          )}
          <button type="button" className="icon-btn cable-dock-close" aria-label="Close cable mode" onClick={props.onClose}>
            <IconClose size={14} />
          </button>
        </div>
      </header>

      <datalist id="cable-types">
        {PATCH_TYPES.map((t) => (
          <option key={t.id} value={t.id} />
        ))}
      </datalist>
      <datalist id="cable-devices">
        {deviceNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {[...portLists.values()].map((p) => (
        <datalist key={p.id} id={p.id}>
          {[...new Set([...p.outputs, ...p.inputs])].map((port) => (
            <option key={port} value={port} />
          ))}
        </datalist>
      ))}

      <div className="cable-dock-body" ref={tableRef}>
        {tab === 'patch' &&
          (cables.length ? (
            <table className="cable-table">
              <thead>
                <tr>
                  <th className="c-type">Cable type</th>
                  <th className="c-label">Cable label</th>
                  <th className="c-len">Cable length</th>
                  <th>From item</th>
                  <th>Output</th>
                  <th className="c-arrow" aria-label="to">
                    →
                  </th>
                  <th>To item</th>
                  <th>Input</th>
                  <th className="c-pull">Pull</th>
                  <th className="c-del" aria-label="Delete" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((cable) => {
                  const row = rows.get(cable.id) ?? null;
                  const fromPorts = portLists.get(deviceKey(cable.from.item))?.id;
                  const toPorts = portLists.get(deviceKey(cable.to.item))?.id;
                  const active = props.activeId === cable.id;
                  return (
                    <tr
                      key={cable.id}
                      data-row={cable.id}
                      className={active ? 'is-active' : undefined}
                      onFocus={() => !active && props.onActive(cable.id, row)}
                      onClick={() => !active && props.onActive(cable.id, row)}
                    >
                      <td className="c-type">
                        <i className="cable-swatch" style={{ background: patchColor(cable.type) }} aria-hidden />
                        <Cell
                          value={cable.type}
                          list="cable-types"
                          label="Cable type"
                          disabled={!editable}
                          onCommit={(v) => update(cable.id, (c) => ({ ...c, type: canonicalType(v) || 'Other' }))}
                        />
                      </td>
                      <td className="c-label">
                        <Cell
                          value={cable.label ?? ''}
                          label="Cable label"
                          disabled={!editable}
                          onCommit={(v) => update(cable.id, (c) => ({ ...c, label: v.trim() || undefined }))}
                        />
                      </td>
                      <td className="c-len">
                        <Cell
                          value={cable.lengthFt ? formatFeet(cable.lengthFt) : ''}
                          label="Cable length"
                          className="num"
                          placeholder={row?.needFt != null ? formatFeet(Math.ceil(row.needFt)) : ''}
                          disabled={!editable}
                          onCommit={(v) => {
                            const ft = parseLengthFt(v);
                            if (v.trim() && ft == null) {
                              props.onError(`Type a length like 50' or 15m`);
                              return;
                            }
                            update(cable.id, (c) => ({ ...c, lengthFt: ft ?? undefined }));
                          }}
                        />
                      </td>
                      <td>
                        <Cell
                          value={cable.from.item}
                          list="cable-devices"
                          label="From item"
                          disabled={!editable}
                          className={row && !row.fromId && cable.from.item ? 'is-off-plan' : undefined}
                          onCommit={(v) => update(cable.id, (c) => ({ ...c, from: { item: v.trim(), port: c.from.port } }))}
                        />
                      </td>
                      <td>
                        <Cell
                          value={cable.from.port}
                          list={fromPorts}
                          label="Output"
                          disabled={!editable}
                          onCommit={(v) => update(cable.id, (c) => ({ ...c, from: { ...c.from, port: v.trim() } }))}
                        />
                      </td>
                      <td className="c-arrow" aria-hidden>
                        →
                      </td>
                      <td>
                        <Cell
                          value={cable.to.item}
                          list="cable-devices"
                          label="To item"
                          disabled={!editable}
                          className={row && !row.toId && cable.to.item ? 'is-off-plan' : undefined}
                          onCommit={(v) => update(cable.id, (c) => ({ ...c, to: { item: v.trim(), port: c.to.port } }))}
                        />
                      </td>
                      <td>
                        <Cell
                          value={cable.to.port}
                          list={toPorts}
                          label="Input"
                          disabled={!editable}
                          onCommit={(v) => update(cable.id, (c) => ({ ...c, to: { ...c.to, port: v.trim() } }))}
                        />
                      </td>
                      <td className="c-pull">
                        {row && (
                          <span className={`cable-pull is-${row.source}`} title={`${SOURCE_TEXT[row.source]}${row.needFt != null ? ` · needs ${formatFeet(row.needFt)}` : ''}`}>
                            <strong className="num">{row.stockFt != null ? formatFeet(row.stockFt) : '?'}</strong>
                            <span>{row.source === 'unknown' ? SOURCE_TEXT.unknown : row.pullName}</span>
                          </span>
                        )}
                      </td>
                      <td className="c-del">
                        <button
                          type="button"
                          className="icon-btn btn-danger cable-del"
                          aria-label="Delete cable"
                          disabled={!editable}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (active) props.onActive(null, null);
                            void save({ ...list, cables: cables.filter((c) => c.id !== cable.id) }, 'Cable deleted');
                          }}
                        >
                          <IconTrash size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="cable-empty">
              <strong>No cables yet</strong>
              <span>Import your patch list CSV, or add cables one at a time.</span>
            </div>
          ))}

        {tab === 'pull' &&
          (report?.pull.length ? (
            <table className="cable-table cable-pull-table">
              <thead>
                <tr>
                  <th>Cable to pull</th>
                  <th className="c-type">Type</th>
                  <th className="num">Count</th>
                  <th>Length from</th>
                </tr>
              </thead>
              <tbody>
                {report.pull.map((line) => (
                  <tr key={line.name}>
                    <td>{line.name}</td>
                    <td className="c-type">
                      <i className="cable-swatch" style={{ background: patchColor(line.type) }} aria-hidden />
                      {line.type}
                    </td>
                    <td className="num">{line.count}</td>
                    <td className="cable-muted">
                      {line.stockFt == null
                        ? 'Place both ends on the plan, or type a length'
                        : line.estimated === line.count
                          ? 'The plan'
                          : line.estimated
                            ? `The plan (${line.estimated}), typed (${line.count - line.estimated})`
                            : 'Typed'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Total</td>
                  <td className="num">{pullTotal}</td>
                  <td className="cable-muted">These lines are on the pull sheet export.</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="cable-empty">
              <strong>Nothing to pull yet</strong>
              <span>Cables in the patch list are counted here by stock length.</span>
            </div>
          ))}

        {tab === 'devices' &&
          (devices.length ? (
            <table className="cable-table cable-device-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>On the plan as</th>
                  <th>Area</th>
                  <th>Outputs</th>
                  <th>Inputs</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => {
                  const own = (report?.devices ?? []).find((x) => deviceKey(x.name) === deviceKey(d.name));
                  const sameName = (report?.planNames ?? []).find((n) => deviceKey(n) === deviceKey(d.name));
                  const suggested = suggestPorts(d.name);
                  return (
                    <tr key={d.name}>
                      <td>{d.name}</td>
                      <td>
                        <Select
                          aria-label={`${d.name} on the plan`}
                          value={own?.planName ?? ''}
                          disabled={!editable}
                          onChange={(e) => setDevice(d.name, (x) => ({ ...x, planName: e.target.value || undefined }))}
                        >
                          <option value="">{sameName ? `${sameName} (same name)` : 'Not placed'}</option>
                          {(report?.planNames ?? []).map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td>
                        <Cell
                          value={own?.zone ?? ''}
                          label={`${d.name} area`}
                          placeholder="FOH, Video World…"
                          disabled={!editable}
                          onCommit={(v) => setDevice(d.name, (x) => ({ ...x, zone: v.trim() || undefined }))}
                        />
                      </td>
                      <td>
                        <Cell
                          value={(own?.outputs ?? []).join(', ')}
                          label={`${d.name} outputs`}
                          placeholder={[...new Set([...d.outputs, ...suggested.outputs])].slice(0, 6).join(', ') || 'Add outputs, comma separated'}
                          disabled={!editable}
                          onCommit={(v) => setDevice(d.name, (x) => ({ ...x, outputs: v.split(',').map((p) => p.trim()).filter(Boolean) }))}
                        />
                      </td>
                      <td>
                        <Cell
                          value={(own?.inputs ?? []).join(', ')}
                          label={`${d.name} inputs`}
                          placeholder={[...new Set([...d.inputs, ...suggested.inputs])].slice(0, 6).join(', ') || 'Add inputs, comma separated'}
                          disabled={!editable}
                          onCommit={(v) => setDevice(d.name, (x) => ({ ...x, inputs: v.split(',').map((p) => p.trim()).filter(Boolean) }))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="cable-empty">
              <strong>No devices yet</strong>
              <span>Devices appear here as cables name them.</span>
            </div>
          ))}
      </div>
    </section>
  );
}
