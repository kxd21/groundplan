/**
 * Port suggestions for common show gear.
 *
 * These are starting points, named the way crews write them on a patch list,
 * not a spec sheet. Ports a plan's own patch list uses are always added on top
 * (see patchDevices), and a person can add their own per device, so a wrong or
 * missing suggestion never blocks anything.
 */

import { deviceKey } from './patch.js';

export interface PortSuggestion {
  match: RegExp;
  inputs: string[];
  outputs: string[];
}

const range = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

export const PORT_SUGGESTIONS: PortSuggestion[] = [
  // Blackmagic switchers.
  {
    match: /atem 4 m\/?e constellation/,
    inputs: [...range('In ', 1, 40), 'Ref In'],
    outputs: [...range('AUX ', 1, 24), 'MV-1', 'MV-2', 'MV-3', 'MV-4', 'Network'],
  },
  {
    match: /atem 2 m\/?e constellation/,
    inputs: [...range('In ', 1, 20), 'Ref In'],
    outputs: [...range('AUX ', 1, 12), 'MV-1', 'MV-2', 'Network'],
  },
  {
    match: /atem 1 m\/?e constellation/,
    inputs: [...range('In ', 1, 10), 'Ref In'],
    outputs: [...range('AUX ', 1, 6), 'MV-1', 'Network'],
  },
  {
    match: /atem (sdi extreme|sdi pro|sdi)/,
    inputs: [...range('In ', 1, 8), 'Network'],
    outputs: ['Out 1', 'Out 2', 'Out 3', 'USB-C Webcam', 'Network'],
  },
  {
    match: /atem (mini|extreme)/,
    inputs: [...range('HDMI In ', 1, 8), 'Network'],
    outputs: ['HDMI Out 1', 'HDMI Out 2', 'USB-C Webcam', 'Network'],
  },
  {
    match: /atem camera control panel|atem 1 m\/?e advanced panel|atem 2 m\/?e advanced panel|atem.*panel/,
    inputs: [],
    outputs: ['Out 1', 'Ethernet'],
  },
  // Decimator converters.
  {
    match: /decimator 12g[- ]cross/,
    inputs: ['In SDI', 'In HDMI'],
    outputs: ['Out SDI 1', 'Out SDI 2', 'Out SDI 3', 'Out HDMI'],
  },
  {
    match: /decimator (md-)?cross/,
    inputs: ['In SDI', 'In HDMI'],
    outputs: ['Out SDI 1', 'Out SDI 2', 'Out SDI 3', 'Out HDMI'],
  },
  {
    match: /md-?lx|decimator md/,
    inputs: ['In SDI', 'In HDMI'],
    outputs: ['Out SDI 1', 'Out SDI 2', 'Out HDMI'],
  },
  {
    match: /bi ?directional|bidirectional/,
    inputs: ['SDI In 1', 'SDI In 2', 'HDMI In 1', 'HDMI In 2'],
    outputs: ['SDI Out 1', 'SDI Out 2', 'HDMI Out 1', 'HDMI Out 2'],
  },
  {
    match: /sdi to hdmi/,
    inputs: ['SDI', 'In 1'],
    outputs: ['HDMI', 'Out 1', 'Loop SDI'],
  },
  {
    match: /hdmi to sdi/,
    inputs: ['HDMI'],
    outputs: ['SDI', 'Out 1', 'Out 2'],
  },
  // Roland switchers.
  {
    match: /v-?160hd/,
    inputs: [...range('SDI ', 1, 8), ...range('HDMI ', 1, 8)],
    outputs: ['SDI 1', 'SDI 2', 'SDI 3', 'HDMI 1', 'HDMI 2', 'HDMI 3 MENU', 'USB Stream'],
  },
  {
    match: /v-?1 ?sdi/,
    inputs: ['SDI 1', 'SDI 2', 'SDI 3', 'HDMI 4'],
    outputs: ['PGM', 'MULTIVIEW', 'HDMI PGM', 'Audio Out'],
  },
  {
    match: /v-?60hd/,
    inputs: [...range('SDI ', 1, 4), 'HDMI 5', 'HDMI 6'],
    outputs: ['SDI PGM', 'SDI AUX', 'HDMI PGM', 'HDMI PVW'],
  },
  // Recorders and cameras.
  {
    match: /shogun 7/,
    inputs: ['12G SDI >in1', '12G SDI >in2', '3G SDI >in3', '3G SDI >in4', 'HDMI In'],
    outputs: ['12G SDI Out', 'HDMI Out'],
  },
  {
    match: /ursa studio fiber converter|studio fiber converter|fiber optic to 12g sdi/,
    inputs: ['SMPTE Fiber', 'SDI IP 1 (retur 1 PGM)', 'SDI IP 2', 'SDI IP 3', 'REF IN'],
    outputs: ['SDI OP 1', 'SDI OP 2', 'REF OP', 'Talkback'],
  },
  {
    match: /ursa broadcast|ursa mini|camera fiber converter/,
    inputs: ['SDI In', 'SMPTE Fiber'],
    outputs: ['12G SDI Out', 'SMPTE Fiber'],
  },
  {
    match: /pxw|camcorder|cv50\d|mini camera|ptz|camera/,
    inputs: [],
    outputs: ['SDI', 'HDMI'],
  },
  // Displays, computers, network.
  {
    match: /projector/,
    inputs: ['SDI', 'HDMI', 'HDBaseT', 'Network'],
    outputs: [],
  },
  {
    match: /production monitor/,
    inputs: ['SDI IN 1', 'SDI IN 2', 'HDMI'],
    outputs: ['SDI OUT 1', 'SDI OUT 2'],
  },
  {
    match: /monitor|\btv\b|display|uhd/,
    inputs: ['HDMI 1', 'HDMI 2', 'SDI In'],
    outputs: [],
  },
  {
    match: /macbook|laptop|\bpc\b|computer|playback/,
    inputs: ['Ethernet'],
    outputs: ['HDMI', 'USB-C', 'Ethernet'],
  },
  {
    match: /dgs-?108|8 port.*switch/,
    inputs: range('LAN ', 1, 8),
    outputs: range('LAN ', 1, 8),
  },
  {
    match: /network switch|gigabit switch|ethernet switch/,
    inputs: range('LAN ', 1, 16),
    outputs: range('LAN ', 1, 16),
  },
];

/** Suggested ports for a device name, or empty lists when nothing matches. */
export function suggestPorts(name: string): { inputs: string[]; outputs: string[] } {
  const k = deviceKey(name);
  const hit = PORT_SUGGESTIONS.find((s) => s.match.test(k));
  return hit ? { inputs: [...hit.inputs], outputs: [...hit.outputs] } : { inputs: [], outputs: [] };
}
