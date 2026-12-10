/**
 * Checks on-screen text against docs/copy-guide.md:
 *  - US spelling (Color, Center, Gray, catalog…)
 *  - "gear", not "equipment"
 *  - hints stay short (about two lines)
 *
 * Only text people read is checked: JSX text and display attributes
 * (title, placeholder, aria-label, data-tooltip, label, description, hint).
 * Class names, ids, keys and search synonyms are left alone.
 */
import ts from 'typescript';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', 'src', 'renderer', 'src');
const MAX_HINT = 170;
const DISPLAY_ATTRS = new Set(['title', 'placeholder', 'aria-label', 'data-tooltip', 'label', 'description', 'hint', 'aria-description']);
const BRITISH = /\b([Cc]olours?|[Gg]reys?|[Cc]entres?|[Cc]entred|[Cc]entring|[Mm]etres?|[Oo]rganis(e|ed|ing)|[Rr]ecognis(e|ed)|[Bb]ehaviour|[Ff]avourite|[Ll]icence|[Cc]atalogues?|[Aa]nalyse|[Oo]ptimis(e|ed)|[Cc]ustomis(e|ed)|[Tt]ravelling|[Cc]ancelled|[Ll]abelled|[Mm]odelled|[Cc]olouring|[Cc]oloured)\b/;
const EQUIPMENT = /\b[Ee]quipment\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

// Settings text is being reworded on PR 95; drop this once it merges.
const SKIP = new Set(['SettingsDialog.tsx']);

const problems: string[] = [];
let checked = 0;
for (const file of walk(ROOT)) {
  if (SKIP.has(file.slice(ROOT.length + 1))) continue;
  const src = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const report = (node: ts.Node, text: string, why: string) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
    problems.push(`${file.slice(ROOT.length + 1)}:${line + 1}  ${why}: "${text.slice(0, 90)}"`);
  };
  const check = (node: ts.Node, raw: string) => {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text || !/[a-z]/i.test(text)) return;
    checked++;
    if (BRITISH.test(text)) report(node, text, 'British spelling');
    if (EQUIPMENT.test(text)) report(node, text, 'say "gear", not "equipment"');
    if (text.length > MAX_HINT) report(node, text, `over ${MAX_HINT} characters`);
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) check(n, n.text);
    if (ts.isJsxAttribute(n) && n.initializer && DISPLAY_ATTRS.has(n.name.getText(sf))) {
      const init = n.initializer;
      if (ts.isStringLiteral(init)) check(init, init.text);
      else if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) {
        check(init.expression, init.expression.text);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

if (problems.length) {
  console.log(`copy check: ${problems.length} problem(s) — see docs/copy-guide.md`);
  for (const p of problems) console.log('  FAIL  ' + p);
  process.exit(1);
}
console.log(`copy check: ${checked} strings follow docs/copy-guide.md`);
