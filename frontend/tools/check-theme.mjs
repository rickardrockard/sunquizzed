/**
 * Run by `npm run lint`. The rule it enforces, for everything outside src/theme/:
 *
 * - Colours and fonts are set in stylesheets only, and come from theme variables. Corners and
 *   shadows do too.
 * - Inline styles and style bindings set sizes and positions, nothing else.
 * - A variable read without a fallback is set by the theme or in the same file.
 *
 * Stylesheets are read with PostCSS, templates with the Angular compiler and components with
 * TypeScript. What they cannot read is refused. Styles set from code, such as
 * `element.style.color`, are not seen.
 */
import { TmplAstRecursiveVisitor, parseTemplate, tmplAstVisitAll } from '@angular/compiler';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import ts from 'typescript';

const words = (text) => new Set(text.trim().split(/\s+/));

const COLOUR_NAMES = words(`aliceblue antiquewhite aqua aquamarine azure beige bisque black
  blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral
  cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey
  darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
  darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray
  dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod
  gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush
  lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen
  lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey
  lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
  mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
  mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive
  olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip
  peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown
  salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow
  springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
  yellowgreen
  accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field
  fieldtext graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext
  visitedtext`);

/** Properties whose words are names the author chose, so a colour name there is no colour. */
const NAMES = /^(grid|animation|container|counter|transition|will-change|view-transition|anchor)/;
/** What an inline style or a style binding may set. */
const LAYOUT =
  /^((min-|max-)?(width|height|inline-size|block-size)|top|right|bottom|left|inset(-.+)?|margin(-.+)?|padding(-.+)?|(row-|column-)?gap|flex(-.+)?|grid(-.+)?|order|justify-.+|align-.+|place-.+|text-align|transform|translate|rotate|scale|z-index|opacity|display|visibility|position|overflow(-.+)?|aspect-ratio|border(-.+)?-(radius|width)|outline-(offset|width))$/;
const RADIUS = /^border(-.+)?-radius$/;
/** SVG attributes that are styles in disguise. */
const PAINT = words('fill stroke color stop-color flood-color lighting-color font font-family');
/** The attributes of the old <font> element that set its look. */
const PRESENTATION = words('color face');
/** Whether an attribute or property of an element sets its look. HTML ignores the case. */
function presents(element, name) {
  const lower = name.toLowerCase();
  return lower === 'bgcolor' || (element.name.toLowerCase() === 'font' && PRESENTATION.has(lower));
}
const PAINT_KEYWORDS = /^(none|currentColor|inherit|context-fill|context-stroke|url\(#[\w-]+\))$/;
const KEYWORD = /^(none|inherit|initial|unset|revert|revert-layer)$/;
const GENERIC_FONT =
  /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|ui-[a-z-]+)$/;
// A theme's font, with nothing but generic families as its fallback.
const THEME_FONT = /^var\(\s*--font-(?!weight)[\w-]+\s*(?:,(.*))?\)$/;

const FONT_VARIABLE = /^--font-(?!weight)/;
const SIZE = /^(-?[\d.]|(calc|clamp|min|max)\()/;
/** An address of another service: with a scheme, or starting with two slashes. */
const OUTSIDE = /^\s*(?:url\(\s*)?['"]?\s*(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** Splits a value at commas, or at spaces and slashes, outside parentheses. */
function split(value, separator) {
  const parts = [''];
  let depth = 0;
  for (const char of value) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    if (depth === 0 && separator.test(char)) {
      parts.push('');
    } else {
      parts[parts.length - 1] += char;
    }
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

function hasColour(property, value) {
  const rest = value
    .replace(/(['"])(?:\\.|(?!\1).)*\1/g, ' ')
    .replace(/url\([^)]*\)/gi, ' ')
    .replace(/--[\w-]+/g, '--v');
  if (/#[0-9a-f]{3,8}(?![\w-])/i.test(rest)) {
    return true;
  }
  // A colour function is fine only if it derives from a variable: rgb(from var(--a) r g b / 50%).
  const functions = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)\(/gi;
  for (const match of rest.matchAll(functions)) {
    const args = rest.slice(match.index + match[0].length);
    if (!/^\s*from\s+var\([^)]*\)[^)]*(?<![\w-])[rgbhslwabcxyz](?![\w-])/i.test(args)) {
      return true;
    }
  }
  return (
    !NAMES.test(property) &&
    (rest.match(/(?<![\w-])[a-z]+(?![\w(-])/gi) ?? []).some((word) =>
      COLOUR_NAMES.has(word.toLowerCase()),
    )
  );
}

const isGeneric = (family) => GENERIC_FONT.test(family);

function isThemeVariable(family) {
  const match = THEME_FONT.exec(family);
  return match !== null && split(match[1] ?? '', /,/).every(isGeneric);
}

function isThemeFont(property, value) {
  if (KEYWORD.test(value)) {
    return true;
  }
  const [first, ...others] = split(value, /,/);
  // In the shorthand, the family comes last, after style, weight and size.
  const family = property === 'font' ? split(first, /\s/).at(-1) : first;
  return (
    isThemeVariable(family) && others.every((other) => isGeneric(other) || isThemeVariable(other))
  );
}

/** What is wrong with one CSS declaration, or null. */
export function faultIn(property, raw) {
  const name = property.startsWith('--') ? property : property.toLowerCase();
  const value = raw.replace(/\s*!important$/i, '').trim();
  if (hasColour(name, value)) {
    return 'a fixed colour';
  }
  if ((name === 'font' || name === 'font-family') && !isThemeFont(name, value)) {
    return 'a fixed font';
  }
  // A variable named like a font would pass as one of the theme's, so it may only hold one.
  if (FONT_VARIABLE.test(name) && !SIZE.test(value) && !isThemeFont('font-family', value)) {
    return 'a fixed font';
  }
  const fromTheme = (part) =>
    KEYWORD.test(part) || (/^[\w-]*\(.*\)$/.test(part) && part.includes('var(--'));
  if (RADIUS.test(name)) {
    const parts = split(value, /[\s/]/);
    return parts.every((part) => part === '0' || part === '50%' || fromTheme(part))
      ? null
      : 'a fixed corner';
  }
  if (name === 'box-shadow' || name === 'text-shadow') {
    const parts = split(value, /,/);
    return parts.every((part) => KEYWORD.test(part) || /^var\(.*\)$/.test(part))
      ? null
      : 'a fixed shadow';
  }
  return null;
}

/** The faults and the use of variables in one file. */
class Report {
  faults = [];
  set = new Set();
  read = [];

  constructor(file) {
    this.file = file;
  }

  add(line, what) {
    this.faults.push(`${this.file}:${line}: ${what}`);
  }

  declaration(line, property, value) {
    const fault = faultIn(property, value);
    if (fault) {
      this.add(line, `${fault} in "${property}: ${value}"`);
    }
    if (property.startsWith('--')) {
      this.set.add(property);
    }
    for (const match of value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
      this.read.push({ name: match[1], line });
    }
  }

  stylesheet(css, line = 1) {
    let root;
    try {
      root = postcss.parse(css);
    } catch (error) {
      this.add(line + (error.line ?? 1) - 1, `CSS that cannot be read: ${error.reason}`);
      return;
    }
    root.walkDecls((decl) =>
      this.declaration(line + decl.source.start.line - 1, decl.prop, decl.value),
    );
    root.walkAtRules(/^import$/i, (rule) => {
      if (OUTSIDE.test(rule.params)) {
        this.add(
          line + rule.source.start.line - 1,
          `an @import of another service: ${rule.params}`,
        );
      }
    });
  }

  /** An inline style: `width: 40%; --left: 3px`. */
  inline(style, line) {
    let root;
    try {
      root = postcss.parse(`a{${style}}`);
    } catch {
      this.add(line, `an inline style that cannot be read: "${style}"`);
      return;
    }
    root.walkDecls(({ prop, value }) => {
      if (this.mayBeSet(prop, value)) {
        this.declaration(line, prop, value);
      } else {
        this.add(line, `an inline style for "${prop}": set it in a stylesheet`);
      }
    });
  }

  /** Data may set a variable to a number or a length, never to a colour or a font. */
  mayBeSet(property, value) {
    return property.startsWith('--')
      ? /^-?[\d.]+([a-z]+|%)?$/i.test(value)
      : LAYOUT.test(property.toLowerCase());
  }

  binding(input, line) {
    // Binding types of the compiler: 0 property, 1 attribute, 3 style.
    const { type, name, unit } = input;
    const source = input.value.source?.trim() ?? '';
    if (type === 3) {
      const property = name.startsWith('--')
        ? name.replace('%NS%', '')
        : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      const allowed = property.startsWith('--') ? unit !== null : LAYOUT.test(property);
      if (!allowed) {
        this.add(line, `a binding for "${property}": set it in a stylesheet`);
        return;
      }
      if (property.startsWith('--')) {
        this.set.add(property);
      }
      // A radius written out in the template is as fixed as one in a stylesheet.
      const literal = /^'([^']*)'$|^"([^"]*)"$|^(-?[\d.]+)$/.exec(source);
      if (RADIUS.test(property) && literal) {
        this.declaration(line, property, (literal[1] ?? literal[2] ?? literal[3]) + (unit ?? ''));
      }
    } else if ((type === 0 && /^(style|ngStyle)$/.test(name)) || (type === 1 && name === 'style')) {
      this.add(line, `a binding of "${name}", which can set anything: use a class`);
    } else if (type === 1 && PAINT.has(name)) {
      this.add(line, `a binding for "${name}": set it in a stylesheet`);
    }
  }

  template(html, line = 1) {
    const parsed = parseTemplate(html, this.file, { preserveWhitespaces: true });
    for (const error of parsed.errors ?? []) {
      this.add(line + error.span.start.line, `a template that cannot be read: ${error.msg}`);
    }
    for (const css of parsed.styles) {
      const at = html.indexOf(css);
      this.stylesheet(css, line + (at < 0 ? 0 : html.slice(0, at).split('\n').length - 1));
    }
    const report = this;
    class Visitor extends TmplAstRecursiveVisitor {
      visitElement(element) {
        report.element(element, line);
        super.visitElement(element);
      }
      visitTemplate(template) {
        // Its element is visited as a child, unless it is an <ng-template> of its own.
        if (template.tagName === 'ng-template') {
          report.element({ ...template, name: template.tagName }, line);
        }
        super.visitTemplate(template);
      }
    }
    tmplAstVisitAll(new Visitor(), parsed.nodes);
  }

  element(element, line) {
    const at = (node) => line + node.sourceSpan.start.line;
    for (const attribute of element.attributes) {
      const { name, value } = attribute;
      if (name === 'style') {
        this.inline(value, at(attribute));
      } else if (name.startsWith('style.') && !LAYOUT.test(name.split('.')[1])) {
        this.add(at(attribute), `an attribute "${name}": set it in a stylesheet`);
      } else if (presents(element, name)) {
        this.add(at(attribute), `an attribute "${name}": set it in a stylesheet`);
      } else if (element.name.startsWith(':svg:') && PAINT.has(name)) {
        if (!PAINT_KEYWORDS.test(value.trim())) {
          this.add(at(attribute), `an attribute "${name}": set it in a stylesheet`);
        }
      }
    }
    for (const input of element.inputs) {
      if (presents(element, input.name)) {
        this.add(at(input), `a binding for "${input.name}": set it in a stylesheet`);
      } else {
        this.binding(input, at(input));
      }
    }
  }

  /** The styles, template and host bindings written in a component or directive. */
  component(source) {
    const tree = ts.createSourceFile(this.file, source, ts.ScriptTarget.Latest, true);
    const lineOf = (node) => tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const text = (node) => {
      if (ts.isStringLiteralLike(node)) {
        return node.text;
      }
      this.add(lineOf(node), 'write styles, templates and host styles as plain strings');
      return null;
    };
    const host = (key, node) => {
      if (/^\(/.test(key)) {
        return;
      }
      const value = key.startsWith('[') ? 'value' : text(node);
      if (value !== null) {
        const quoted = value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        this.template(`<div ${key}="${quoted}"></div>`, lineOf(node));
      }
    };
    const metadata = (object) => {
      for (const property of object.properties) {
        if (!ts.isPropertyAssignment(property)) {
          this.add(lineOf(property), 'write the metadata of a component out, without spreads');
          continue;
        }
        const key = property.name.text;
        const value = property.initializer;
        if (key === 'styleUrl' || key === 'styleUrls') {
          // Only .css files are read, so another kind of file would go unchecked.
          for (const node of ts.isArrayLiteralExpression(value) ? value.elements : [value]) {
            const url = text(node);
            if (url !== null && !url.endsWith('.css')) {
              this.add(lineOf(node), `styles in "${url}", which is not a .css file`);
            }
          }
        } else if (key === 'styles') {
          for (const node of ts.isArrayLiteralExpression(value) ? value.elements : [value]) {
            const css = text(node);
            if (css !== null) {
              this.stylesheet(css, lineOf(node));
            }
          }
        } else if (key === 'template') {
          const html = text(value);
          if (html !== null) {
            this.template(html, lineOf(value));
          }
        } else if (key === 'host') {
          if (!ts.isObjectLiteralExpression(value)) {
            this.add(lineOf(value), 'write host bindings out where the component is declared');
            continue;
          }
          for (const entry of value.properties) {
            if (ts.isPropertyAssignment(entry)) {
              host(entry.name.text, entry.initializer);
            } else {
              this.add(lineOf(entry), 'write host bindings out, without spreads');
            }
          }
        }
      }
    };
    const visit = (node) => {
      if (ts.isDecorator(node) && ts.isCallExpression(node.expression)) {
        const decorator = node.expression.expression.getText();
        const [argument] = node.expression.arguments;
        if (/^(Component|Directive)$/.test(decorator) && argument) {
          if (ts.isObjectLiteralExpression(argument)) {
            metadata(argument);
          } else {
            this.add(lineOf(argument), 'write the metadata of a component out');
          }
        } else if (decorator === 'HostBinding' && argument) {
          const key = text(argument);
          if (key !== null) {
            host(`[${key}]`, argument);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
}

/** The faults in one file, as `file:line: what`. */
export function check(file, text, theme) {
  const report = new Report(file);
  if (file.endsWith('.css')) {
    report.stylesheet(text);
  } else if (file.endsWith('.html')) {
    report.template(text);
  } else {
    report.component(text);
  }
  for (const { name, line } of report.read) {
    if (!theme.has(name) && !report.set.has(name)) {
      report.add(line, `${name} is not set by the theme`);
    }
  }
  return report.faults;
}

function filesUnder(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const theme = new Set();
  postcss
    .parse(readFileSync(join(root, 'src/theme/calm.css'), 'utf8'))
    .walkDecls(/^--/, (decl) => void theme.add(decl.prop));
  const faults = ['src', 'design'].flatMap((directory) =>
    filesUnder(join(root, directory)).flatMap((path) => {
      const file = relative(root, path);
      const skip = file.startsWith('src/theme/') || !/(?<!\.spec|\.d)\.(css|ts|html)$/.test(file);
      return skip ? [] : check(file, readFileSync(path, 'utf8'), theme);
    }),
  );
  if (faults.length) {
    console.error(faults.join('\n'));
    console.error('Use the variables of the theme: see "Themes" in frontend/README.md.');
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
