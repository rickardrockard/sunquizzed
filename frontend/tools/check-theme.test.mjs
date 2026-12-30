import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from './check-theme.mjs';

const theme = new Set([
  '--color-ink',
  '--color-focus',
  '--font-body',
  '--font-display',
  '--font-weight-strong',
  '--text-large',
  '--radius-small',
  '--shadow-card',
]);
const faults = (file, text) => check(file, text, theme);
const component = (metadata) => faults('a.ts', `@Component({ ${metadata} })\nclass A {}`);

for (const [what, css] of [
  ['a hex colour', 'a { color: #1f5a56; }'],
  ['a colour function', 'a { border: 1px solid rgb(0 0 0 / 50%); }'],
  ['a relative colour with fixed channels', 'a { color: rgb(from var(--color-ink) 255 0 0); }'],
  ['a named colour', 'a { background: white; }'],
  ['a system colour', 'a { border-top: 1px solid GrayText }'],
  ['a colour in light-dark', 'a { color: light-dark(black, var(--color-ink)); }'],
  ['a colour as a fallback', 'a { color: var(--color-ink, #000); }'],
  ['a named colour in a variable of its own', 'a { --tint: tomato; }'],
  ['a colour in a decoration', 'a { text-decoration: underline red; }'],
  ['a colour in a filter', 'a { filter: drop-shadow(0 0 2px red); }'],
  ['a colour in a rule between columns', 'a { column-rule: 1px solid red; }'],
  ['a colour after an attribute selector', 'a[href] { color: red; }'],
  ['a font', 'a { font-family: Arial, sans-serif; }'],
  ['a generic font alone', 'a { font-family: serif; }'],
  ['a font as a fallback', 'a { font-family: var(--font-body, Arial); }'],
  ['the font shorthand', 'a { font: 1rem serif; }'],
  ['a corner', 'a { border-radius: 4px; }'],
  ['a corner beside a variable', 'a { border-radius: var(--radius-small) 4px; }'],
  ['a shadow', 'a { box-shadow: 0 0 2px var(--color-ink); }'],
  ['a variable the theme does not set', 'a { color: var(--color-nothing); }'],
  ['CSS it cannot read', 'a { color: red'],
  ['an @import of another service', "@import 'https://fonts.example.com/css?family=A';"],
  ['an @import without a scheme', '@import url(//example.com/a.css);'],
  ['a font in a local variable', 'a { --font-mine: Arial, sans-serif; }'],
  ['device-cmyk', 'a { color: device-cmyk(0 81% 81% 30%); }'],
]) {
  test(`refuses ${what}`, () => {
    assert.equal(faults('a.css', css).length, 1);
  });
}

for (const [what, template] of [
  ['an inline colour', '<p style="color: red">x</p>'],
  ['an inline theme colour', '<p style="color: var(--color-ink)">x</p>'],
  ['an inline colour in a variable', '<p style="--tint: tomato">x</p>'],
  ['a colour binding', `<p [style.color]="right() ? 'green' : null">x</p>`],
  ['a camel case font binding', `<p [style.fontFamily]="'Arial'">x</p>`],
  ['a corner written in a camel case binding', `<p [style.borderRadius]="'4px'">x</p>`],
  ['a binding of a variable without a unit', '<p [style.--tint]="tint()">x</p>'],
  ['a binding of the whole style', `<p [style]="{ color: 'red', fontFamily: 'Arial' }">x</p>`],
  ['ngStyle', `<p [ngStyle]="{ color: 'red' }">x</p>`],
  ['an interpolated style', '<p style="color: {{ tint() }}">x</p>'],
  ['a bound style attribute', '<p [attr.style]="look()">x</p>'],
  ['a binding of an SVG colour', `<svg><path [attr.fill]="'#fff'" /></svg>`],
  ['an SVG colour', '<svg><stop stop-color="red" /></svg>'],
  ['a binding inside a block', '@if (a) { <p [style.color]="c">x</p> }'],
  ['a binding behind a structural directive', '<p *appIf="a" [style.color]="c">x</p>'],
  ['a colour in a style element', '<style>a { color: red }</style>'],
  ['the colour of a font element', '<font color="red">x</font>'],
  ['bgcolor', '<table bgcolor="#fff"></table>'],
  ['a bound bgcolor', '<table [attr.bgcolor]="tint()"></table>'],
  ['bgcolor in capitals', '<table><tr><td BGCOLOR="red"></td></tr></table>'],
  ['the colour of a font element in capitals', '<font COLOR="red">x</font>'],
  ['a bound colour of a font element', '<font [color]="c">x</font>'],
  ['an interpolated colour of a font element', '<font color="{{ c }}">x</font>'],
  ['a bound face of a font element', '<font [face]="c">x</font>'],
  ['a bound face attribute of a font element', '<font [attr.face]="c">x</font>'],
  ['a plain attribute named like a style binding', '<p style.color="red">x</p>'],
]) {
  test(`refuses ${what} in a template`, () => {
    assert.equal(faults('a.html', template).length, 1, faults('a.html', template).join('\n'));
    assert.equal(component(`template: ${JSON.stringify(template)}`).length, 1);
  });
}

test('refuses fixed values in the styles of a component', () => {
  const source =
    '@Component({\n  styles: `\n    :host {\n      color: red;\n    }\n  `,\n})\nclass A {}';
  assert.match(faults('a.ts', source)[0], /^a\.ts:4: a fixed colour/);
});

test('reads every part of an array of styles', () => {
  const styles = "styles: [`a[href] { color: red; font-family: Arial }`, 'b { color: blue }']";
  assert.equal(component(styles).length, 3);
});

test('refuses styles in the host of a component', () => {
  assert.equal(component("host: { style: 'color: red' }").length, 1);
  assert.equal(component("host: { '[style.color]': 'tint()' }").length, 1);
  assert.equal(component("host: { '[attr.style]': 'look()' }").length, 1);
  assert.equal(faults('a.ts', "class A { @HostBinding('style.color') tint = 'red'; }").length, 1);
});

test('refuses a stylesheet of a component that it would not read', () => {
  assert.equal(component("styleUrl: './a.scss'").length, 1);
  assert.equal(component("styleUrls: ['./a.css', './b.less']").length, 1);
  assert.equal(component('styleUrl: SHARED').length, 1);
  assert.deepEqual(component("styleUrl: './a.css'"), []);
});

test('accepts what stays in the app', () => {
  const css = `
    @import './a.css';
    @import url(../b.css);
    a { --font-mine: var(--font-body), sans-serif; --font-size-mine: 2rem; }
  `;
  assert.deepEqual(faults('a.css', css), []);
});

test('refuses what it cannot read', () => {
  assert.equal(component('styles: SHARED').length, 1);
  assert.equal(component('template: PAGE').length, 1);
  assert.equal(component('...SHARED').length, 1);
});

test('accepts theme variables and what is derived from them', () => {
  const css = `
    a { color: var(--color-ink); font: inherit; font-family: var(--font-body), sans-serif; }
    b { font: var(--font-weight-strong) var(--text-large) / 1.2 var(--font-display), serif; }
    c { border-radius: var(--radius-small) var(--radius-small) 0 0; box-shadow: var(--shadow-card); }
    d { border-radius: calc(var(--radius-small) - 1px); }
    e { color: rgb(from var(--color-ink) r g b / 50%); }
    f { --local: var(--color-ink); background: var(--local); fill: currentColor; }
    g { white-space: nowrap; border: 1px solid transparent; border-radius: 50%; outline: none; }
    h { grid-area: tan; animation-name: red; content: 'red'; width: var(--share, 0%); }
    /* color: red */
  `;
  assert.deepEqual(faults('a.css', css), []);
});

test('accepts sizes and positions set from data', () => {
  const template = `<p [style.width.%]="share()" [style.--left.%]="left()" style="order: 2; --share: 40%"
    [style.border-radius]="corner()" [class.right]="right()">x</p>
    <svg fill="none" stroke="currentColor"><path [attr.d]="shape()" /></svg>`;
  assert.deepEqual(faults('a.html', template), []);
  assert.deepEqual(component("host: { '[style.width.%]': 'share()', '(click)': 'go()' }"), []);
});

test('does not take template references or texts for colours', () => {
  const source = `template: '<div #add></div><p>White: a red colour</p>'`;
  assert.deepEqual(component(source), []);
  assert.deepEqual(faults('a.ts', "const title = 'color: red';"), []);
});
