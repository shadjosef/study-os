(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.StudyPadMath = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants & Safety Limits
  // ---------------------------------------------------------------------------
  const MAX_INPUT_LEN = 4096;
  const MAX_TOKENS = 2000;
  const MAX_DEPTH = 64;
  const MAX_FACTORIAL = 170;
  const MAX_MATRIX_DIM = 32;
  const MAX_SIMPLIFY_PASSES = 12;

  const FORBIDDEN_NAMES = new Set([
    '__proto__', 'constructor', 'prototype',
    'toString', 'valueOf', 'hasOwnProperty',
    'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
    'process', 'global', 'globalThis', 'window', 'document', 'self',
    'require', 'module', 'exports', 'Reflect', 'Proxy', 'Object', 'Array', 'Math',
  ]);

  const CONSTANTS = Object.create(null);
  CONSTANTS.pi = Math.PI;
  CONSTANTS.e = Math.E;
  CONSTANTS.tau = Math.PI * 2;
  CONSTANTS.phi = (1 + Math.sqrt(5)) / 2;

  const SYMBOLIC_CMDS = new Set(['diff', 'derivative', 'integrate', 'int', 'solve', 'simplify']);

  const SINGLE_ARG_MATH_FNS = Object.create(null);
  SINGLE_ARG_MATH_FNS.sin = Math.sin;
  SINGLE_ARG_MATH_FNS.cos = Math.cos;
  SINGLE_ARG_MATH_FNS.tan = Math.tan;
  SINGLE_ARG_MATH_FNS.asin = Math.asin;
  SINGLE_ARG_MATH_FNS.acos = Math.acos;
  SINGLE_ARG_MATH_FNS.atan = Math.atan;
  SINGLE_ARG_MATH_FNS.sinh = Math.sinh;
  SINGLE_ARG_MATH_FNS.cosh = Math.cosh;
  SINGLE_ARG_MATH_FNS.tanh = Math.tanh;
  SINGLE_ARG_MATH_FNS.ln = Math.log;
  SINGLE_ARG_MATH_FNS.log10 = Math.log10;
  SINGLE_ARG_MATH_FNS.log2 = Math.log2;
  SINGLE_ARG_MATH_FNS.exp = Math.exp;
  SINGLE_ARG_MATH_FNS.sqrt = Math.sqrt;
  SINGLE_ARG_MATH_FNS.cbrt = Math.cbrt;
  SINGLE_ARG_MATH_FNS.abs = Math.abs;
  SINGLE_ARG_MATH_FNS.floor = Math.floor;
  SINGLE_ARG_MATH_FNS.ceil = Math.ceil;

  const BUILTIN_FN_NAMES = new Set([
    ...Object.keys(SINGLE_ARG_MATH_FNS),
    'log', 'round', 'min', 'max', 'mod',
    'nCr', 'comb', 'nPr', 'perm', 'fact', 'factorial',
    'sum', 'mean', 'avg', 'std', 'stdp', 'var', 'varp', 'median',
    'npv', 'pv', 'fv', 'pmt', 'cagr', 'gini', 'elast', 'irr',
    'transpose', 'T', 'det', 'inv', 'dot', 'norm', 'linsolve', 'eye', 'zeros', 'trace',
    ...SYMBOLIC_CMDS,
  ]);

  // ---------------------------------------------------------------------------
  // Safe Scope Helpers
  // ---------------------------------------------------------------------------
  function createScope(initial) {
    const vars = Object.create(null);
    const fns = Object.create(null);
    if (initial && typeof initial === 'object') {
      const srcVars = initial.vars && typeof initial.vars === 'object' ? initial.vars : initial;
      for (const k of Object.keys(srcVars)) {
        if (k === 'vars' || k === 'fns') continue;
        if (!FORBIDDEN_NAMES.has(k) && isValidIdent(k)) {
          vars[k] = srcVars[k];
        }
      }
      if (initial.fns && typeof initial.fns === 'object') {
        for (const k of Object.keys(initial.fns)) {
          if (!FORBIDDEN_NAMES.has(k) && isValidIdent(k)) {
            fns[k] = initial.fns[k];
          }
        }
      }
    }
    return { vars, fns };
  }

  function ensureScope(scope) {
    if (scope && typeof scope === 'object' && scope.vars && scope.fns) {
      if (Object.getPrototypeOf(scope.vars) !== null) {
        return createScope(scope);
      }
      return scope;
    }
    return createScope(scope);
  }

  function isValidIdent(name) {
    return typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !FORBIDDEN_NAMES.has(name);
  }

  function assertSafeIdent(name) {
    if (FORBIDDEN_NAMES.has(name)) {
      throw new Error(`Forbidden identifier: ${name}`);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new Error(`Invalid identifier: ${name}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Value Type Helpers
  // ---------------------------------------------------------------------------
  function isVector(v) {
    return Boolean(v && typeof v === 'object' && v.__kind === 'vector' && Array.isArray(v.data));
  }

  function isMatrix(v) {
    return Boolean(v && typeof v === 'object' && v.__kind === 'matrix' && Array.isArray(v.data));
  }

  function isSymbolic(v) {
    return Boolean(v && typeof v === 'object' && v.__kind === 'symbolic' && v.ast);
  }

  function isSolutions(v) {
    return Boolean(v && typeof v === 'object' && v.__kind === 'solutions' && Array.isArray(v.roots));
  }

  function makeVector(data) {
    return { __kind: 'vector', data: data.map((x) => cleanZero(Number(x))) };
  }

  function makeMatrix(data) {
    const rows = data.length;
    const cols = rows > 0 ? data[0].length : 0;
    if (rows === 0 || cols === 0) throw new Error('Matrix cannot be empty');
    if (rows > MAX_MATRIX_DIM || cols > MAX_MATRIX_DIM) {
      throw new Error(`Matrix exceeds max dimension (${MAX_MATRIX_DIM})`);
    }
    const clean = [];
    for (let i = 0; i < rows; i++) {
      if (!Array.isArray(data[i]) || data[i].length !== cols) {
        throw new Error('Matrix rows must all have the same length');
      }
      clean.push(data[i].map((x) => cleanZero(Number(x))));
    }
    return { __kind: 'matrix', rows, cols, data: clean };
  }

  function makeSymbolic(ast) {
    const simp = simplifyAst(ast);
    return {
      __kind: 'symbolic',
      ast: simp,
      text: astToString(simp),
      latex: toLatex(simp),
    };
  }

  function cleanZero(n) {
    if (!Number.isFinite(n)) return n;
    return Object.is(n, -0) || Math.abs(n) < 1e-15 ? 0 : n;
  }

  function cleanNumber(n) {
    if (!Number.isFinite(n)) return n;
    if (Math.abs(n) < 1e-14) return 0;
    const roundedInt = Math.round(n);
    if (Math.abs(n - roundedInt) < 1e-12 && Math.abs(roundedInt) < 1e15) {
      return roundedInt === 0 ? 0 : roundedInt;
    }
    return Number(n.toPrecision(12));
  }

  function formatNumber(n) {
    if (!Number.isFinite(n)) return String(n);
    const c = cleanNumber(n);
    if (c === 0) return '0';
    const abs = Math.abs(c);
    if ((abs >= 1e12 || abs < 1e-6) && abs > 0) {
      return c.toExponential(6).replace(/\.?0+e/, 'e');
    }
    return String(c);
  }

  function formatNumberLatex(n) {
    if (!Number.isFinite(n)) return n > 0 ? '\\infty' : (n < 0 ? '-\\infty' : '\\text{NaN}');
    const s = formatNumber(n);
    if (s.includes('e') || s.includes('E')) {
      const [m, expStr] = s.split(/[eE]/);
      const expNum = parseInt(expStr, 10);
      return `${m} \\times 10^{${expNum}}`;
    }
    return s;
  }

  function formatValue(val) {
    if (typeof val === 'number') return formatNumber(val);
    if (isVector(val)) return `[${val.data.map(formatNumber).join(', ')}]`;
    if (isMatrix(val)) return `[${val.data.map((r) => `[${r.map(formatNumber).join(', ')}]`).join(', ')}]`;
    if (isSymbolic(val)) return val.text;
    if (isSolutions(val)) {
      if (val.roots.length === 0) return 'No real solutions';
      return `${val.variable} = ${val.roots.map(formatNumber).join(', ')}`;
    }
    if (Array.isArray(val)) return `[${val.map(formatValue).join(', ')}]`;
    return String(val ?? '');
  }

  function valueToLatex(val) {
    if (typeof val === 'number') return formatNumberLatex(val);
    if (isVector(val)) {
      return `\\left[${val.data.map(formatNumberLatex).join(',\\; ')}\\right]`;
    }
    if (isMatrix(val)) {
      const body = val.data.map((r) => r.map(formatNumberLatex).join(' & ')).join(' \\\\ ');
      return `\\begin{bmatrix} ${body} \\end{bmatrix}`;
    }
    if (isSymbolic(val)) return val.latex;
    if (isSolutions(val)) {
      if (val.roots.length === 0) return '\\text{No real solutions}';
      return `${identToLatex(val.variable)} = ${val.roots.map(formatNumberLatex).join(',\\; ')}`;
    }
    if (Array.isArray(val)) return `\\left[${val.map(valueToLatex).join(',\\; ')}\\right]`;
    return String(val ?? '');
  }

  // ---------------------------------------------------------------------------
  // Input Preprocessing (Unicode, Superscripts, Radical, Whitespace)
  // ---------------------------------------------------------------------------
  const SUPERSCRIPT_MAP = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    '⁻': '-', '⁺': '+',
  };

  function preprocessSource(raw) {
    let s = String(raw ?? '');
    if (s.length > MAX_INPUT_LEN) {
      throw new Error(`Expression exceeds max length (${MAX_INPUT_LEN})`);
    }
    // Normalize common unicode math glyphs
    s = s
      .replace(/[\u2212\u2013\u2014]/g, '-')
      .replace(/[\u00D7\u00B7\u22C5]/g, '*')
      .replace(/\u00F7/g, '/')
      .replace(/\u03C0/g, 'pi')
      .replace(/[\u00A0\u202F]/g, ' ');

    // Convert unicode superscripts like x² or (x+1)³ -> x^(2) or (x+1)^(3)
    s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (match) => {
      let digits = '';
      for (const ch of match) digits += SUPERSCRIPT_MAP[ch] || '';
      return digits ? `^(${digits})` : match;
    });

    // Convert √(expr) -> sqrt(expr) and √16 / √x -> sqrt(16) / sqrt(x)
    s = s.replace(/√\s*\(/g, 'sqrt(');
    s = s.replace(/√\s*([0-9]+(?:[.,][0-9]+)?|[A-Za-z_][A-Za-z0-9_]*)/g, 'sqrt($1)');

    return s;
  }

  // ---------------------------------------------------------------------------
  // Tokenizer (Context-aware Norwegian Decimal Comma Support)
  // ---------------------------------------------------------------------------
  function tokenize(rawInput, { allowCommaDecimal = true } = {}) {
    const src = preprocessSource(rawInput);
    const tokens = [];
    const len = src.length;
    let i = 0;

    // Track whether we are inside a function call (...) or array [...] so commas stay arg separators there
    const parenStack = []; // 'call' | 'group'
    let bracketDepth = 0;

    function prevToken() {
      return tokens.length > 0 ? tokens[tokens.length - 1] : null;
    }

    function inArgContext() {
      if (bracketDepth > 0) return true;
      for (let k = parenStack.length - 1; k >= 0; k--) {
        if (parenStack[k] === 'call') return true;
      }
      return false;
    }

    while (i < len) {
      const ch = src[i];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        i++;
        continue;
      }

      if (tokens.length >= MAX_TOKENS) {
        throw new Error('Expression too complex (token limit exceeded)');
      }

      // Number literal (integer, decimal, optional Norwegian comma decimal, optional sci notation)
      if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < len && src[i + 1] >= '0' && src[i + 1] <= '9')) {
        const start = i;
        let hasDot = false;
        while (i < len && src[i] >= '0' && src[i] <= '9') i++;

        if (i < len && src[i] === '.') {
          hasDot = true;
          i++;
          while (i < len && src[i] >= '0' && src[i] <= '9') i++;
        } else if (
          allowCommaDecimal &&
          !hasDot &&
          !inArgContext() &&
          i < len &&
          src[i] === ',' &&
          i + 1 < len &&
          src[i + 1] >= '0' &&
          src[i + 1] <= '9'
        ) {
          // Check if this looks like English thousand separators e.g. 1,234,567(.89)
          const rest = src.slice(start);
          const thouMatch = rest.match(/^\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![0-9,])/);
          if (thouMatch) {
            const numStr = thouMatch[0].replace(/,/g, '');
            i = start + thouMatch[0].length;
            tokens.push({ type: 'NUMBER', value: Number(numStr), raw: thouMatch[0] });
            continue;
          }
          // Otherwise treat digit,digit outside call/brackets as Norwegian decimal (e.g. 3,14)
          hasDot = true;
          i++;
          while (i < len && src[i] >= '0' && src[i] <= '9') i++;
        }

        // Scientific notation ONLY when e/E is followed by optional +/- and at least one digit
        // So `2e^x` or `2e` stays NUMBER(2) + IDENT(e)!
        if (i < len && (src[i] === 'e' || src[i] === 'E')) {
          let j = i + 1;
          if (j < len && (src[j] === '+' || src[j] === '-')) j++;
          if (j < len && src[j] >= '0' && src[j] <= '9') {
            i = j;
            while (i < len && src[i] >= '0' && src[i] <= '9') i++;
          }
        }

        const rawNum = src.slice(start, i).replace(',', '.');
        const val = Number(rawNum);
        if (!Number.isFinite(val)) {
          throw new Error(`Invalid number literal: ${rawNum}`);
        }
        tokens.push({ type: 'NUMBER', value: val, raw: rawNum });
        continue;
      }

      // Identifier
      if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_') {
        const start = i;
        while (
          i < len &&
          ((src[i] >= 'A' && src[i] <= 'Z') ||
            (src[i] >= 'a' && src[i] <= 'z') ||
            (src[i] >= '0' && src[i] <= '9') ||
            src[i] === '_')
        ) {
          i++;
        }
        const name = src.slice(start, i);
        if (FORBIDDEN_NAMES.has(name)) {
          throw new Error(`Forbidden identifier: ${name}`);
        }
        // Reject property access immediately (e.g. process.exit(), a.b)
        if (i < len && src[i] === '.') {
          throw new Error(`Unexpected '.' after identifier '${name}'`);
        }
        tokens.push({ type: 'IDENT', value: name });
        continue;
      }

      // Operators & Punctuation
      if (ch === '(') {
        const prev = prevToken();
        const isCall = Boolean(prev && prev.type === 'IDENT');
        parenStack.push(isCall ? 'call' : 'group');
        tokens.push({ type: 'LPAREN', value: '(' });
        i++;
        continue;
      }
      if (ch === ')') {
        if (parenStack.length > 0) parenStack.pop();
        tokens.push({ type: 'RPAREN', value: ')' });
        i++;
        continue;
      }
      if (ch === '[') {
        bracketDepth++;
        tokens.push({ type: 'LBRACKET', value: '[' });
        i++;
        continue;
      }
      if (ch === ']') {
        if (bracketDepth > 0) bracketDepth--;
        tokens.push({ type: 'RBRACKET', value: ']' });
        i++;
        continue;
      }
      if (ch === ',') {
        tokens.push({ type: 'COMMA', value: ',' });
        i++;
        continue;
      }
      if (ch === '=') {
        // Reject == or === politely or treat == as =? Wait: handle == as = for convenience in solve
        if (i + 1 < len && src[i + 1] === '=') {
          i += 2;
        } else {
          i++;
        }
        tokens.push({ type: 'EQ', value: '=' });
        continue;
      }
      if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
        tokens.push({ type: 'OP', value: ch });
        i++;
        continue;
      }
      if (ch === '!' || ch === '%') {
        tokens.push({ type: 'POSTFIX', value: ch });
        i++;
        continue;
      }
      if (ch === "'") {
        tokens.push({ type: 'PRIME', value: "'" });
        i++;
        continue;
      }

      throw new Error(`Unexpected character '${ch}' at position ${i + 1}`);
    }

    tokens.push({ type: 'EOF', value: '' });
    return tokens;
  }

  // ---------------------------------------------------------------------------
  // Recursive-Descent AST Parser
  // ---------------------------------------------------------------------------
  function parseExpression(rawInput, scope = null, opts = {}) {
    const tokens = tokenize(rawInput, opts);
    const userFns = scope && scope.fns ? scope.fns : Object.create(null);
    let pos = 0;
    let depth = 0;

    function peek(offset = 0) {
      return tokens[Math.min(pos + offset, tokens.length - 1)];
    }

    function consume() {
      return tokens[pos++];
    }

    function expect(type, val) {
      const tok = peek();
      if (tok.type !== type || (val !== undefined && tok.value !== val)) {
        throw new Error(`Expected ${val || type}, got '${tok.value || tok.type}'`);
      }
      return consume();
    }

    function enter() {
      depth++;
      if (depth > MAX_DEPTH) throw new Error('Expression nesting too deep');
    }

    function leave() {
      depth--;
    }

    function parseEquation() {
      enter();
      try {
        let left = parseAddSub();
        if (peek().type === 'EQ') {
          consume();
          const right = parseAddSub();
          left = { type: 'Equation', left, right };
        }
        return left;
      } finally {
        leave();
      }
    }

    function parseAddSub() {
      enter();
      try {
        let node = parseMulDiv();
        while (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
          const op = consume().value;
          const right = parseMulDiv();
          node = { type: 'Binary', op, left: node, right };
        }
        return node;
      } finally {
        leave();
      }
    }

    function parseMulDiv() {
      enter();
      try {
        let node = parseSignedTerm();
        while (peek().type === 'OP' && (peek().value === '*' || peek().value === '/')) {
          const op = consume().value;
          const right = parseSignedTerm();
          node = { type: 'Binary', op, left: node, right };
        }
        return node;
      } finally {
        leave();
      }
    }

    function parseSignedTerm() {
      enter();
      try {
        if (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
          const op = consume().value;
          const arg = parseSignedTerm();
          if (op === '+') return arg;
          return { type: 'Unary', op: '-', arg };
        }
        return parseImplicitMul();
      } finally {
        leave();
      }
    }

    function canStartImplicitFactor(prevNode, nextTok) {
      if (nextTok.type === 'IDENT' || nextTok.type === 'LPAREN' || nextTok.type === 'LBRACKET') {
        return true;
      }
      // Allow `(x+1)2` or `5!2` -> implicit mul after grouped/postfix, never after bare number
      if (nextTok.type === 'NUMBER' && prevNode.type !== 'Number') {
        return true;
      }
      return false;
    }

    function parseImplicitMul() {
      enter();
      try {
        let node = parsePower();
        while (canStartImplicitFactor(node, peek())) {
          const right = parsePower();
          node = { type: 'Binary', op: '*', left: node, right, implicit: true };
        }
        return node;
      } finally {
        leave();
      }
    }

    function parsePower() {
      enter();
      try {
        let base = parsePostfix();
        if (peek().type === 'OP' && peek().value === '^') {
          consume();
          // Right-associative AND allows unary sign in exponent: 2^-3, 2^3^2
          const exp = parseSignedTerm();
          return { type: 'Binary', op: '^', left: base, right: exp };
        }
        return base;
      } finally {
        leave();
      }
    }

    function parsePostfix() {
      enter();
      try {
        let node = parsePrimary();
        while (peek().type === 'POSTFIX') {
          const op = consume().value;
          node = { type: 'Postfix', op, arg: node };
        }
        return node;
      } finally {
        leave();
      }
    }

    function isKnownFunctionName(name) {
      return BUILTIN_FN_NAMES.has(name) || Boolean(userFns[name]);
    }

    function parsePrimary() {
      enter();
      try {
        const tok = peek();

        if (tok.type === 'NUMBER') {
          consume();
          return { type: 'Number', value: tok.value };
        }

        if (tok.type === 'IDENT') {
          consume();
          const name = tok.value;

          // Support f'(x) shorthand for derivative of user-defined function
          let primeCount = 0;
          while (peek().type === 'PRIME') {
            consume();
            primeCount++;
          }
          if (primeCount > 0) {
            expect('LPAREN', '(');
            const arg = parseAddSub();
            expect('RPAREN', ')');
            let callNode = { type: 'Call', name, args: [{ type: 'Ident', name: '__prime_var__' }] };
            let out = callNode;
            for (let p = 0; p < primeCount; p++) {
              out = { type: 'Call', name: 'diff', args: [out, { type: 'Ident', name: '__prime_var__' }] };
            }
            return { type: 'Call', name: 'diff', args: [
              primeCount === 1 ? callNode : out.args[0],
              { type: 'Ident', name: '__prime_var__' },
              arg,
            ] };
          }

          if (peek().type === 'LPAREN') {
            // Distinguish function call vs implicit multiplication like x(x+1) or pi(x+1)
            const isConst = Object.prototype.hasOwnProperty.call(CONSTANTS, name);
            const isKnownFn = isKnownFunctionName(name);
            const nextAfterParen = peek(1);

            // If this is a known function OR we're about to define `f(x) = ...`, parse call args
            // Lookahead to detect `f(x, y) = ...` even when `f` is not defined yet!
            let looksLikeFnDef = false;
            if (!isKnownFn && !isConst) {
              let k = 1;
              while (peek(k).type !== 'EOF' && peek(k).type !== 'RPAREN') k++;
              if (peek(k).type === 'RPAREN' && peek(k + 1).type === 'EQ') {
                looksLikeFnDef = true;
              }
            }

            // Single-letter unknown variable (or constant like pi) followed by `(expr)` is implicit mul
            // UNLESS it's a function definition `f(x) = ...` or has 0 or 2+ args (like `f(1, 2)`).
            if (isConst || (!isKnownFn && !looksLikeFnDef && name.length === 1 && nextAfterParen.type !== 'RPAREN')) {
              // Check if single argument inside parens (no top-level comma)
              let k = 1;
              let pDepth = 1;
              let hasTopComma = false;
              while (peek(k).type !== 'EOF' && pDepth > 0) {
                const t = peek(k);
                if (t.type === 'LPAREN' || t.type === 'LBRACKET') pDepth++;
                else if (t.type === 'RPAREN' || t.type === 'RBRACKET') pDepth--;
                else if (t.type === 'COMMA' && pDepth === 1) hasTopComma = true;
                k++;
              }
              if (!hasTopComma) {
                return { type: 'Ident', name };
              }
            }

            consume(); // '('
            const args = [];
            if (peek().type !== 'RPAREN') {
              // Inside solve(...), first arg can be an Equation `lhs = rhs`
              args.push(parseEquation());
              while (peek().type === 'COMMA') {
                consume();
                args.push(parseEquation());
              }
            }
            expect('RPAREN', ')');
            return { type: 'Call', name, args };
          }

          return { type: 'Ident', name };
        }

        if (tok.type === 'LPAREN') {
          consume();
          const inner = parseAddSub();
          expect('RPAREN', ')');
          return inner;
        }

        if (tok.type === 'LBRACKET') {
          consume();
          const items = [];
          if (peek().type !== 'RBRACKET') {
            items.push(parseAddSub());
            while (peek().type === 'COMMA') {
              consume();
              if (peek().type === 'RBRACKET') break; // tolerate trailing comma
              items.push(parseAddSub());
            }
          }
          expect('RBRACKET', ']');
          return { type: 'Array', items };
        }

        throw new Error(`Unexpected token '${tok.value || tok.type}'`);
      } finally {
        leave();
      }
    }

    const ast = parseEquation();
    if (peek().type !== 'EOF') {
      throw new Error(`Unexpected token '${peek().value || peek().type}'`);
    }
    return ast;
  }

  // ---------------------------------------------------------------------------
  // AST Utilities: Clone, Substitute, Free Variables, User Function Expansion
  // ---------------------------------------------------------------------------
  function astDependsOn(node, varName) {
    if (!node) return false;
    switch (node.type) {
      case 'Number': return false;
      case 'Ident': return node.name === varName;
      case 'Unary':
      case 'Postfix': return astDependsOn(node.arg, varName);
      case 'Binary':
      case 'Equation': return astDependsOn(node.left, varName) || astDependsOn(node.right, varName);
      case 'Call': return node.args.some((a) => astDependsOn(a, varName));
      case 'Array': return node.items.some((a) => astDependsOn(a, varName));
      default: return false;
    }
  }

  function substituteAst(node, map) {
    if (!node) return node;
    switch (node.type) {
      case 'Number': return { type: 'Number', value: node.value };
      case 'Ident':
        if (Object.prototype.hasOwnProperty.call(map, node.name)) {
          return substituteAst(map[node.name], Object.create(null));
        }
        return { type: 'Ident', name: node.name };
      case 'Unary':
        return { type: 'Unary', op: node.op, arg: substituteAst(node.arg, map) };
      case 'Postfix':
        return { type: 'Postfix', op: node.op, arg: substituteAst(node.arg, map) };
      case 'Binary':
        return { type: 'Binary', op: node.op, left: substituteAst(node.left, map), right: substituteAst(node.right, map) };
      case 'Equation':
        return { type: 'Equation', left: substituteAst(node.left, map), right: substituteAst(node.right, map) };
      case 'Call':
        return { type: 'Call', name: node.name, args: node.args.map((a) => substituteAst(a, map)) };
      case 'Array':
        return { type: 'Array', items: node.items.map((a) => substituteAst(a, map)) };
      default:
        return node;
    }
  }

  function expandUserFunctions(node, scope, depth = 0) {
    if (!node || !scope || depth > 12) return node;
    const fns = scope.fns || Object.create(null);
    switch (node.type) {
      case 'Number':
      case 'Ident':
        return node;
      case 'Unary':
        return { type: 'Unary', op: node.op, arg: expandUserFunctions(node.arg, scope, depth) };
      case 'Postfix':
        return { type: 'Postfix', op: node.op, arg: expandUserFunctions(node.arg, scope, depth) };
      case 'Binary':
        return {
          type: 'Binary',
          op: node.op,
          left: expandUserFunctions(node.left, scope, depth),
          right: expandUserFunctions(node.right, scope, depth),
        };
      case 'Equation':
        return {
          type: 'Equation',
          left: expandUserFunctions(node.left, scope, depth),
          right: expandUserFunctions(node.right, scope, depth),
        };
      case 'Array':
        return { type: 'Array', items: node.items.map((x) => expandUserFunctions(x, scope, depth)) };
      case 'Call': {
        const expArgs = node.args.map((a) => expandUserFunctions(a, scope, depth));
        const fnDef = fns[node.name];
        if (fnDef && !BUILTIN_FN_NAMES.has(node.name) && expArgs.length === fnDef.params.length) {
          const map = Object.create(null);
          for (let i = 0; i < fnDef.params.length; i++) {
            map[fnDef.params[i]] = expArgs[i];
          }
          const inlined = substituteAst(fnDef.ast, map);
          return expandUserFunctions(inlined, scope, depth + 1);
        }
        return { type: 'Call', name: node.name, args: expArgs };
      }
      default:
        return node;
    }
  }

  function collectFreeVars(node, scope = null, out = new Set()) {
    if (!node) return out;
    switch (node.type) {
      case 'Ident':
        if (!Object.prototype.hasOwnProperty.call(CONSTANTS, node.name)) {
          if (!scope || !Object.prototype.hasOwnProperty.call(scope.vars || {}, node.name)) {
            out.add(node.name);
          }
        }
        break;
      case 'Unary':
      case 'Postfix':
        collectFreeVars(node.arg, scope, out);
        break;
      case 'Binary':
      case 'Equation':
        collectFreeVars(node.left, scope, out);
        collectFreeVars(node.right, scope, out);
        break;
      case 'Call':
        if (SYMBOLIC_CMDS.has(node.name)) {
          // For diff(expr, x), skip bound variable arg
          if (node.args[0]) collectFreeVars(node.args[0], scope, out);
        } else {
          for (const a of node.args) collectFreeVars(a, scope, out);
        }
        break;
      case 'Array':
        for (const it of node.items) collectFreeVars(it, scope, out);
        break;
      default:
        break;
    }
    return out;
  }

  function astEquals(a, b) {
    if (a === b) return true;
    if (!a || !b || a.type !== b.type) return false;
    switch (a.type) {
      case 'Number': return Math.abs(a.value - b.value) < 1e-12;
      case 'Ident': return a.name === b.name;
      case 'Unary':
      case 'Postfix': return a.op === b.op && astEquals(a.arg, b.arg);
      case 'Binary': return a.op === b.op && astEquals(a.left, b.left) && astEquals(a.right, b.right);
      case 'Equation': return astEquals(a.left, b.left) && astEquals(a.right, b.right);
      case 'Call':
        return a.name === b.name && a.args.length === b.args.length && a.args.every((x, idx) => astEquals(x, b.args[idx]));
      case 'Array':
        return a.items.length === b.items.length && a.items.every((x, idx) => astEquals(x, b.items[idx]));
      default:
        return false;
    }
  }

  function gcdInt(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b !== 0) {
      const t = a % b;
      a = b;
      b = t;
    }
    return a || 1;
  }

  // ---------------------------------------------------------------------------
  // Algebraic Simplifier
  // ---------------------------------------------------------------------------
  function numNode(v) {
    return { type: 'Number', value: cleanNumber(v) };
  }

  function isNum(n, target) {
    if (!n || n.type !== 'Number') return false;
    return target === undefined ? true : Math.abs(n.value - target) < 1e-12;
  }

  function isIntNum(n) {
    return n && n.type === 'Number' && Number.isInteger(n.value) && Math.abs(n.value) < 1e9;
  }

  function flattenMul(node, out) {
    if (node.type === 'Binary' && node.op === '*') {
      flattenMul(node.left, out);
      flattenMul(node.right, out);
    } else if (node.type === 'Unary' && node.op === '-') {
      out.push(numNode(-1));
      flattenMul(node.arg, out);
    } else {
      out.push(node);
    }
  }

  function flattenAdd(node, sign, out) {
    if (node.type === 'Binary' && node.op === '+') {
      flattenAdd(node.left, sign, out);
      flattenAdd(node.right, sign, out);
    } else if (node.type === 'Binary' && node.op === '-') {
      flattenAdd(node.left, sign, out);
      flattenAdd(node.right, -sign, out);
    } else if (node.type === 'Unary' && node.op === '-') {
      flattenAdd(node.arg, -sign, out);
    } else {
      out.push({ sign, node });
    }
  }

  function splitCoeffAndBase(node) {
    if (node.type === 'Number') {
      return { coeff: node.value, baseKey: '__CONST__', baseNode: null };
    }
    if (node.type === 'Unary' && node.op === '-') {
      const inner = splitCoeffAndBase(node.arg);
      return { coeff: -inner.coeff, baseKey: inner.baseKey, baseNode: inner.baseNode };
    }
    if (node.type === 'Binary' && node.op === '*') {
      if (node.left.type === 'Number') {
        return { coeff: node.left.value, baseKey: astToString(node.right), baseNode: node.right };
      }
      if (node.right.type === 'Number') {
        return { coeff: node.right.value, baseKey: astToString(node.left), baseNode: node.left };
      }
    }
    return { coeff: 1, baseKey: astToString(node), baseNode: node };
  }

  function simplifyOnce(node) {
    if (!node) return node;
    switch (node.type) {
      case 'Number':
        return numNode(node.value);
      case 'Ident':
        return node;
      case 'Equation':
        return { type: 'Equation', left: simplifyOnce(node.left), right: simplifyOnce(node.right) };
      case 'Array':
        return { type: 'Array', items: node.items.map(simplifyOnce) };
      case 'Postfix': {
        const arg = simplifyOnce(node.arg);
        if (arg.type === 'Number') {
          if (node.op === '%') return numNode(arg.value / 100);
          if (node.op === '!' && Number.isInteger(arg.value) && arg.value >= 0 && arg.value <= 20) {
            return numNode(factorial(arg.value));
          }
        }
        return { type: 'Postfix', op: node.op, arg };
      }
      case 'Unary': {
        const arg = simplifyOnce(node.arg);
        if (node.op === '+') return arg;
        if (arg.type === 'Number') return numNode(-arg.value);
        if (arg.type === 'Unary' && arg.op === '-') return arg.arg;
        if (arg.type === 'Binary' && arg.op === '*' && arg.left.type === 'Number') {
          return simplifyOnce({ type: 'Binary', op: '*', left: numNode(-arg.left.value), right: arg.right });
        }
        return { type: 'Unary', op: '-', arg };
      }
      case 'Call': {
        const args = node.args.map(simplifyOnce);
        if (args.length === 1) {
          const a = args[0];
          if (node.name === 'ln' || node.name === 'log') {
            if (isNum(a, 1)) return numNode(0);
            if (a.type === 'Ident' && a.name === 'e') return numNode(1);
            if (a.type === 'Call' && a.name === 'exp' && a.args.length === 1) return a.args[0];
          }
          if (node.name === 'exp' && isNum(a, 0)) return numNode(1);
          if (node.name === 'sin' && isNum(a, 0)) return numNode(0);
          if (node.name === 'cos' && isNum(a, 0)) return numNode(1);
          if (node.name === 'tan' && isNum(a, 0)) return numNode(0);
          if (node.name === 'sqrt' && a.type === 'Number' && a.value >= 0) {
            const r = Math.sqrt(a.value);
            if (Number.isInteger(r)) return numNode(r);
          }
        }
        return { type: 'Call', name: node.name, args };
      }
      case 'Binary': {
        const left = simplifyOnce(node.left);
        const right = simplifyOnce(node.right);
        const op = node.op;

        if (op === '+' || op === '-') {
          const flat = [];
          flattenAdd({ type: 'Binary', op, left, right }, 1, flat);
          let constSum = 0;
          const terms = new Map(); // key -> { coeff, baseNode }
          const order = [];
          for (const item of flat) {
            const { coeff, baseKey, baseNode } = splitCoeffAndBase(item.node);
            const signed = item.sign * coeff;
            if (baseKey === '__CONST__') {
              constSum += signed;
            } else {
              if (!terms.has(baseKey)) {
                terms.set(baseKey, { coeff: signed, baseNode });
                order.push(baseKey);
              } else {
                terms.get(baseKey).coeff += signed;
              }
            }
          }
          const pieces = [];
          for (const k of order) {
            const t = terms.get(k);
            const c = cleanNumber(t.coeff);
            if (Math.abs(c) < 1e-12) continue;
            if (Math.abs(c - 1) < 1e-12) {
              pieces.push({ sign: 1, node: t.baseNode });
            } else if (Math.abs(c + 1) < 1e-12) {
              pieces.push({ sign: -1, node: t.baseNode });
            } else if (c > 0) {
              pieces.push({ sign: 1, node: { type: 'Binary', op: '*', left: numNode(c), right: t.baseNode } });
            } else {
              pieces.push({ sign: -1, node: { type: 'Binary', op: '*', left: numNode(-c), right: t.baseNode } });
            }
          }
          const cleanConst = cleanNumber(constSum);
          if (Math.abs(cleanConst) >= 1e-12) {
            if (cleanConst > 0) pieces.push({ sign: 1, node: numNode(cleanConst) });
            else pieces.push({ sign: -1, node: numNode(-cleanConst) });
          }
          if (pieces.length === 0) return numNode(0);
          let acc = pieces[0].sign < 0
            ? (pieces[0].node.type === 'Number' ? numNode(-pieces[0].node.value) : { type: 'Unary', op: '-', arg: pieces[0].node })
            : pieces[0].node;
          for (let i = 1; i < pieces.length; i++) {
            acc = {
              type: 'Binary',
              op: pieces[i].sign < 0 ? '-' : '+',
              left: acc,
              right: pieces[i].node,
            };
          }
          return acc;
        }

        if (op === '*') {
          const flat = [];
          flattenMul(left, flat);
          flattenMul(right, flat);
          let numProd = 1;
          const factors = [];
          for (const f of flat) {
            if (f.type === 'Number') {
              numProd *= f.value;
            } else {
              factors.push(f);
            }
          }
          numProd = cleanNumber(numProd);
          if (Math.abs(numProd) < 1e-12) return numNode(0);

          // Combine identical base powers: x * x -> x^2, x^2 * x^3 -> x^5
          const combined = [];
          for (const f of factors) {
            let base = f;
            let exp = numNode(1);
            if (f.type === 'Binary' && f.op === '^' && f.right.type === 'Number') {
              base = f.left;
              exp = f.right;
            }
            const match = combined.find((c) => astEquals(c.base, base));
            if (match && match.exp.type === 'Number' && exp.type === 'Number') {
              match.exp = numNode(match.exp.value + exp.value);
            } else {
              combined.push({ base, exp });
            }
          }

          const rebuilt = [];
          for (const item of combined) {
            if (isNum(item.exp, 0)) continue;
            if (isNum(item.exp, 1)) rebuilt.push(item.base);
            else rebuilt.push({ type: 'Binary', op: '^', left: item.base, right: item.exp });
          }

          if (rebuilt.length === 0) return numNode(numProd);
          let acc = rebuilt[0];
          for (let i = 1; i < rebuilt.length; i++) {
            acc = { type: 'Binary', op: '*', left: acc, right: rebuilt[i] };
          }
          if (Math.abs(numProd - 1) < 1e-12) return acc;
          if (Math.abs(numProd + 1) < 1e-12) return { type: 'Unary', op: '-', arg: acc };
          return { type: 'Binary', op: '*', left: numNode(numProd), right: acc };
        }

        if (op === '/') {
          if (isNum(left, 0) && !isNum(right, 0)) return numNode(0);
          if (isNum(right, 1)) return left;
          if (isNum(right, -1)) return simplifyOnce({ type: 'Unary', op: '-', arg: left });
          if (astEquals(left, right) && !isNum(right, 0)) return numNode(1);
          if (left.type === 'Number' && right.type === 'Number' && right.value !== 0) {
            if (isIntNum(left) && isIntNum(right)) {
              const g = gcdInt(left.value, right.value);
              const sgn = right.value < 0 ? -1 : 1;
              const num = (sgn * left.value) / g;
              const den = Math.abs(right.value) / g;
              if (den === 1) return numNode(num);
              return { type: 'Binary', op: '/', left: numNode(num), right: numNode(den) };
            }
            return numNode(left.value / right.value);
          }
          // Cancel numeric factor in (a * expr) / b when both integers
          if (
            left.type === 'Binary' && left.op === '*' && isIntNum(left.left) && isIntNum(right) && right.value !== 0
          ) {
            const g = gcdInt(left.left.value, right.value);
            if (g > 1) {
              const sgn = right.value < 0 ? -1 : 1;
              const nL = simplifyOnce({ type: 'Binary', op: '*', left: numNode((sgn * left.left.value) / g), right: left.right });
              const nR = Math.abs(right.value) / g;
              return nR === 1 ? nL : { type: 'Binary', op: '/', left: nL, right: numNode(nR) };
            }
          }
          // Cancel numeric factor in a / (b * expr)
          if (
            isIntNum(left) && right.type === 'Binary' && right.op === '*' && isIntNum(right.left) && right.left.value !== 0
          ) {
            const g = gcdInt(left.value, right.left.value);
            if (g > 1) {
              const nL = numNode(left.value / g);
              const nR = simplifyOnce({ type: 'Binary', op: '*', left: numNode(right.left.value / g), right: right.right });
              return { type: 'Binary', op: '/', left: nL, right: nR };
            }
          }
          return { type: 'Binary', op: '/', left, right };
        }

        if (op === '^') {
          if (isNum(right, 0)) return numNode(1);
          if (isNum(right, 1)) return left;
          if (isNum(left, 1)) return numNode(1);
          if (isNum(left, 0) && right.type === 'Number' && right.value > 0) return numNode(0);
          if (left.type === 'Number' && right.type === 'Number') {
            if (isIntNum(right) && right.value >= 0 && right.value <= 12) {
              const p = Math.pow(left.value, right.value);
              if (Number.isFinite(p) && Math.abs(p) < 1e12) return numNode(p);
            }
          }
          // (u^a)^b -> u^(a*b) for numeric a, b
          if (left.type === 'Binary' && left.op === '^' && left.right.type === 'Number' && right.type === 'Number') {
            return simplifyOnce({ type: 'Binary', op: '^', left: left.left, right: numNode(left.right.value * right.value) });
          }
          return { type: 'Binary', op: '^', left, right };
        }

        return { type: 'Binary', op, left, right };
      }
      default:
        return node;
    }
  }

  function simplifyAst(node) {
    let cur = node;
    for (let i = 0; i < MAX_SIMPLIFY_PASSES; i++) {
      const next = simplifyOnce(cur);
      if (astEquals(cur, next)) return next;
      cur = next;
    }
    return cur;
  }

  // ---------------------------------------------------------------------------
  // AST -> Readable String & LaTeX Formatter
  // ---------------------------------------------------------------------------
  function precedence(node) {
    if (!node) return 100;
    switch (node.type) {
      case 'Equation': return 5;
      case 'Binary':
        if (node.op === '+' || node.op === '-') return 10;
        if (node.op === '*' || node.op === '/') return 20;
        if (node.op === '^') return 35;
        return 20;
      case 'Unary': return 25;
      case 'Postfix': return 40;
      default: return 50;
    }
  }

  function astToString(node) {
    if (!node) return '';
    switch (node.type) {
      case 'Number': return formatNumber(node.value);
      case 'Ident': return node.name;
      case 'Equation': return `${astToString(node.left)} = ${astToString(node.right)}`;
      case 'Array': return `[${node.items.map(astToString).join(', ')}]`;
      case 'Unary': {
        const inner = astToString(node.arg);
        const needParen = node.arg.type === 'Binary' && (node.arg.op === '+' || node.arg.op === '-');
        return `${node.op}${needParen ? `(${inner})` : inner}`;
      }
      case 'Postfix': {
        const inner = astToString(node.arg);
        const needParen = precedence(node.arg) < 40;
        return `${needParen ? `(${inner})` : inner}${node.op}`;
      }
      case 'Call':
        return `${node.name}(${node.args.map(astToString).join(', ')})`;
      case 'Binary': {
        const p = precedence(node);
        const lp = precedence(node.left);
        const rp = precedence(node.right);

        if (node.op === '+') {
          return `${astToString(node.left)} + ${astToString(node.right)}`;
        }
        if (node.op === '-') {
          const rStr = astToString(node.right);
          const rParen = rp <= p && node.right.type === 'Binary';
          return `${astToString(node.left)} - ${rParen ? `(${rStr})` : rStr}`;
        }
        if (node.op === '*') {
          const lStr = astToString(node.left);
          const rStr = astToString(node.right);
          const lParen = lp < p;
          const rParen = rp < p || (node.right.type === 'Unary');
          const L = lParen ? `(${lStr})` : lStr;
          const R = rParen ? `(${rStr})` : rStr;
          // Clean implicit formatting for `3*x`, `2*x^2`, `2*sin(x)`
          if (
            node.left.type === 'Number' &&
            (node.right.type === 'Ident' ||
              node.right.type === 'Call' ||
              (node.right.type === 'Binary' && node.right.op === '^' && node.right.left.type === 'Ident'))
          ) {
            return `${L}${R}`;
          }
          return `${L} * ${R}`;
        }
        if (node.op === '/') {
          const lStr = astToString(node.left);
          const rStr = astToString(node.right);
          const lParen = lp < p;
          const rParen = rp <= p;
          return `${lParen ? `(${lStr})` : lStr} / ${rParen ? `(${rStr})` : rStr}`;
        }
        if (node.op === '^') {
          const lStr = astToString(node.left);
          const rStr = astToString(node.right);
          const lParen = lp <= p || (node.left.type === 'Number' && node.left.value < 0);
          const rParen = rp < p;
          return `${lParen ? `(${lStr})` : lStr}^${rParen ? `(${rStr})` : rStr}`;
        }
        return `${astToString(node.left)} ${node.op} ${astToString(node.right)}`;
      }
      default:
        return '';
    }
  }

  const LATEX_FN_MAP = {
    sin: '\\sin', cos: '\\cos', tan: '\\tan',
    asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan',
    sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh',
    ln: '\\ln', log: '\\log', log10: '\\log_{10}', log2: '\\log_{2}',
  };

  function identToLatex(name) {
    if (name === 'pi') return '\\pi';
    if (name === 'tau') return '\\tau';
    if (name === 'phi') return '\\varphi';
    if (name === 'theta') return '\\theta';
    if (name === 'alpha') return '\\alpha';
    if (name === 'beta') return '\\beta';
    if (name === 'gamma') return '\\gamma';
    if (name === 'lambda') return '\\lambda';
    if (name === 'sigma') return '\\sigma';
    if (name === 'mu') return '\\mu';
    if (name.length === 1) return name;
    const m = name.match(/^([A-Za-z]+)_?(\d+)$/);
    if (m) return `${m[1]}_{${m[2]}}`;
    return `\\mathrm{${name.replace(/_/g, '\\_')}}`;
  }

  function toLatex(nodeOrStr) {
    if (typeof nodeOrStr === 'string') {
      try {
        return toLatex(parseExpression(nodeOrStr));
      } catch {
        return nodeOrStr;
      }
    }
    const node = nodeOrStr;
    if (!node) return '';
    switch (node.type) {
      case 'Number': return formatNumberLatex(node.value);
      case 'Ident': return identToLatex(node.name);
      case 'Equation': return `${toLatex(node.left)} = ${toLatex(node.right)}`;
      case 'Array': {
        const is2D = node.items.length > 0 && node.items.every((it) => it.type === 'Array');
        if (is2D) {
          const rows = node.items.map((r) => r.items.map(toLatex).join(' & ')).join(' \\\\ ');
          return `\\begin{bmatrix} ${rows} \\end{bmatrix}`;
        }
        return `\\left[${node.items.map(toLatex).join(',\\; ')}\\right]`;
      }
      case 'Unary': {
        const inner = toLatex(node.arg);
        const needParen = node.arg.type === 'Binary' && (node.arg.op === '+' || node.arg.op === '-');
        return `${node.op}${needParen ? `\\left(${inner}\\right)` : inner}`;
      }
      case 'Postfix': {
        const inner = toLatex(node.arg);
        const needParen = precedence(node.arg) < 40;
        const suffix = node.op === '%' ? '\\%' : '!';
        return `${needParen ? `\\left(${inner}\\right)` : inner}${suffix}`;
      }
      case 'Call': {
        if (node.name === 'sqrt' && node.args.length === 1) {
          return `\\sqrt{${toLatex(node.args[0])}}`;
        }
        if (node.name === 'cbrt' && node.args.length === 1) {
          return `\\sqrt[3]{${toLatex(node.args[0])}}`;
        }
        if (node.name === 'abs' && node.args.length === 1) {
          return `\\left|${toLatex(node.args[0])}\\right|`;
        }
        if (node.name === 'exp' && node.args.length === 1) {
          return `e^{${toLatex(node.args[0])}}`;
        }
        const texFn = LATEX_FN_MAP[node.name] || `\\operatorname{${node.name.replace(/_/g, '\\_')}}`;
        return `${texFn}\\left(${node.args.map(toLatex).join(',\\; ')}\\right)`;
      }
      case 'Binary': {
        const p = precedence(node);
        const lp = precedence(node.left);
        const rp = precedence(node.right);

        if (node.op === '+') return `${toLatex(node.left)} + ${toLatex(node.right)}`;
        if (node.op === '-') {
          const rStr = toLatex(node.right);
          const rParen = rp <= p && node.right.type === 'Binary';
          return `${toLatex(node.left)} - ${rParen ? `\\left(${rStr}\\right)` : rStr}`;
        }
        if (node.op === '/') {
          return `\\frac{${toLatex(node.left)}}{${toLatex(node.right)}}`;
        }
        if (node.op === '*') {
          const lStr = toLatex(node.left);
          const rStr = toLatex(node.right);
          const lParen = lp < p;
          const rParen = rp < p || node.right.type === 'Unary';
          const L = lParen ? `\\left(${lStr}\\right)` : lStr;
          const R = rParen ? `\\left(${rStr}\\right)` : rStr;
          if (
            node.left.type === 'Number' &&
            (node.right.type === 'Ident' ||
              node.right.type === 'Call' ||
              (node.right.type === 'Binary' && node.right.op === '^' && node.right.left.type === 'Ident'))
          ) {
            return `${L}${R}`;
          }
          return `${L} \\cdot ${R}`;
        }
        if (node.op === '^') {
          const lStr = toLatex(node.left);
          const rStr = toLatex(node.right);
          const lParen = lp <= p || (node.left.type === 'Number' && node.left.value < 0) || (node.left.type === 'Binary' && node.left.op === '/');
          return `${lParen ? `\\left(${lStr}\\right)` : `{${lStr}}`}^{${rStr}}`;
        }
        return `${toLatex(node.left)} ${node.op} ${toLatex(node.right)}`;
      }
      default:
        return '';
    }
  }

  // ---------------------------------------------------------------------------
  // Symbolic Differentiation
  // ---------------------------------------------------------------------------
  function differentiateAst(node, v) {
    if (!astDependsOn(node, v)) return numNode(0);

    switch (node.type) {
      case 'Number': return numNode(0);
      case 'Ident': return node.name === v ? numNode(1) : numNode(0);
      case 'Unary':
        return node.op === '-'
          ? { type: 'Unary', op: '-', arg: differentiateAst(node.arg, v) }
          : differentiateAst(node.arg, v);
      case 'Postfix':
        if (node.op === '%') {
          return { type: 'Binary', op: '/', left: differentiateAst(node.arg, v), right: numNode(100) };
        }
        throw new Error(`Cannot symbolically differentiate '${node.op}'`);
      case 'Binary': {
        const u = node.left;
        const w = node.right;
        if (node.op === '+' || node.op === '-') {
          return { type: 'Binary', op: node.op, left: differentiateAst(u, v), right: differentiateAst(w, v) };
        }
        if (node.op === '*') {
          if (!astDependsOn(u, v)) return { type: 'Binary', op: '*', left: u, right: differentiateAst(w, v) };
          if (!astDependsOn(w, v)) return { type: 'Binary', op: '*', left: differentiateAst(u, v), right: w };
          return {
            type: 'Binary',
            op: '+',
            left: { type: 'Binary', op: '*', left: differentiateAst(u, v), right: w },
            right: { type: 'Binary', op: '*', left: u, right: differentiateAst(w, v) },
          };
        }
        if (node.op === '/') {
          if (!astDependsOn(w, v)) {
            return { type: 'Binary', op: '/', left: differentiateAst(u, v), right: w };
          }
          const du = differentiateAst(u, v);
          const dw = differentiateAst(w, v);
          return {
            type: 'Binary',
            op: '/',
            left: {
              type: 'Binary',
              op: '-',
              left: { type: 'Binary', op: '*', left: du, right: w },
              right: { type: 'Binary', op: '*', left: u, right: dw },
            },
            right: { type: 'Binary', op: '^', left: w, right: numNode(2) },
          };
        }
        if (node.op === '^') {
          const uDep = astDependsOn(u, v);
          const wDep = astDependsOn(w, v);
          if (uDep && !wDep) {
            // Power rule: w * u^(w-1) * du
            const du = differentiateAst(u, v);
            const expMinus1 = simplifyAst({ type: 'Binary', op: '-', left: w, right: numNode(1) });
            return {
              type: 'Binary',
              op: '*',
              left: {
                type: 'Binary',
                op: '*',
                left: w,
                right: { type: 'Binary', op: '^', left: u, right: expMinus1 },
              },
              right: du,
            };
          }
          if (!uDep && wDep) {
            // Exponential rule: u^w * ln(u) * dw
            const dw = differentiateAst(w, v);
            if (u.type === 'Ident' && u.name === 'e') {
              return { type: 'Binary', op: '*', left: node, right: dw };
            }
            return {
              type: 'Binary',
              op: '*',
              left: {
                type: 'Binary',
                op: '*',
                left: node,
                right: { type: 'Call', name: 'ln', args: [u] },
              },
              right: dw,
            };
          }
          // Generalized u(x)^w(x) = u^w * (dw*ln(u) + w*du/u)
          const du = differentiateAst(u, v);
          const dw = differentiateAst(w, v);
          return {
            type: 'Binary',
            op: '*',
            left: node,
            right: {
              type: 'Binary',
              op: '+',
              left: { type: 'Binary', op: '*', left: dw, right: { type: 'Call', name: 'ln', args: [u] } },
              right: { type: 'Binary', op: '/', left: { type: 'Binary', op: '*', left: w, right: du }, right: u },
            },
          };
        }
        throw new Error(`Unsupported operator in diff: ${node.op}`);
      }
      case 'Call': {
        const fn = node.name;
        if (node.args.length === 0) return numNode(0);
        const u = node.args[0];
        const du = differentiateAst(u, v);
        switch (fn) {
          case 'sin':
            return { type: 'Binary', op: '*', left: { type: 'Call', name: 'cos', args: [u] }, right: du };
          case 'cos':
            return { type: 'Binary', op: '*', left: { type: 'Unary', op: '-', arg: { type: 'Call', name: 'sin', args: [u] } }, right: du };
          case 'tan':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Binary', op: '^', left: { type: 'Call', name: 'cos', args: [u] }, right: numNode(2) },
            };
          case 'asin':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Call', name: 'sqrt', args: [{ type: 'Binary', op: '-', left: numNode(1), right: { type: 'Binary', op: '^', left: u, right: numNode(2) } }] },
            };
          case 'acos':
            return {
              type: 'Unary',
              op: '-',
              arg: {
                type: 'Binary',
                op: '/',
                left: du,
                right: { type: 'Call', name: 'sqrt', args: [{ type: 'Binary', op: '-', left: numNode(1), right: { type: 'Binary', op: '^', left: u, right: numNode(2) } }] },
              },
            };
          case 'atan':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Binary', op: '+', left: numNode(1), right: { type: 'Binary', op: '^', left: u, right: numNode(2) } },
            };
          case 'sinh':
            return { type: 'Binary', op: '*', left: { type: 'Call', name: 'cosh', args: [u] }, right: du };
          case 'cosh':
            return { type: 'Binary', op: '*', left: { type: 'Call', name: 'sinh', args: [u] }, right: du };
          case 'tanh':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Binary', op: '^', left: { type: 'Call', name: 'cosh', args: [u] }, right: numNode(2) },
            };
          case 'exp':
            return { type: 'Binary', op: '*', left: { type: 'Call', name: 'exp', args: [u] }, right: du };
          case 'ln':
            return { type: 'Binary', op: '/', left: du, right: u };
          case 'log':
            if (node.args.length === 2 && !astDependsOn(node.args[1], v)) {
              return {
                type: 'Binary',
                op: '/',
                left: du,
                right: { type: 'Binary', op: '*', left: u, right: { type: 'Call', name: 'ln', args: [node.args[1]] } },
              };
            }
            return { type: 'Binary', op: '/', left: du, right: u };
          case 'log10':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Binary', op: '*', left: u, right: { type: 'Call', name: 'ln', args: [numNode(10)] } },
            };
          case 'log2':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Binary', op: '*', left: u, right: { type: 'Call', name: 'ln', args: [numNode(2)] } },
            };
          case 'sqrt':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: { type: 'Binary', op: '*', left: numNode(2), right: { type: 'Call', name: 'sqrt', args: [u] } },
            };
          case 'cbrt':
            return {
              type: 'Binary',
              op: '/',
              left: du,
              right: {
                type: 'Binary',
                op: '*',
                left: numNode(3),
                right: { type: 'Binary', op: '^', left: u, right: { type: 'Binary', op: '/', left: numNode(2), right: numNode(3) } },
              },
            };
          case 'abs':
            return {
              type: 'Binary',
              op: '*',
              left: { type: 'Binary', op: '/', left: u, right: { type: 'Call', name: 'abs', args: [u] } },
              right: du,
            };
          default:
            throw new Error(`Cannot symbolically differentiate function '${fn}'`);
        }
      }
      default:
        throw new Error(`Cannot symbolically differentiate node type '${node.type}'`);
    }
  }

  // ---------------------------------------------------------------------------
  // Symbolic Antiderivatives (Basic Elementary) & Adaptive Simpson Integrator
  // ---------------------------------------------------------------------------
  function extractLinear(node, v) {
    // Returns { a, b } if node is a*v + b with a != 0 and a,b independent of v
    if (!astDependsOn(node, v)) return { a: numNode(0), b: node };
    if (node.type === 'Ident' && node.name === v) return { a: numNode(1), b: numNode(0) };
    if (node.type === 'Unary' && node.op === '-') {
      const inner = extractLinear(node.arg, v);
      if (!inner) return null;
      return { a: simplifyAst({ type: 'Unary', op: '-', arg: inner.a }), b: simplifyAst({ type: 'Unary', op: '-', arg: inner.b }) };
    }
    if (node.type === 'Binary') {
      if (node.op === '+' || node.op === '-') {
        const l = extractLinear(node.left, v);
        const r = extractLinear(node.right, v);
        if (!l || !r) return null;
        return {
          a: simplifyAst({ type: 'Binary', op: node.op, left: l.a, right: r.a }),
          b: simplifyAst({ type: 'Binary', op: node.op, left: l.b, right: r.b }),
        };
      }
      if (node.op === '*') {
        if (!astDependsOn(node.left, v)) {
          const r = extractLinear(node.right, v);
          if (!r) return null;
          return {
            a: simplifyAst({ type: 'Binary', op: '*', left: node.left, right: r.a }),
            b: simplifyAst({ type: 'Binary', op: '*', left: node.left, right: r.b }),
          };
        }
        if (!astDependsOn(node.right, v)) {
          const l = extractLinear(node.left, v);
          if (!l) return null;
          return {
            a: simplifyAst({ type: 'Binary', op: '*', left: l.a, right: node.right }),
            b: simplifyAst({ type: 'Binary', op: '*', left: l.b, right: node.right }),
          };
        }
      }
      if (node.op === '/' && !astDependsOn(node.right, v)) {
        const l = extractLinear(node.left, v);
        if (!l) return null;
        return {
          a: simplifyAst({ type: 'Binary', op: '/', left: l.a, right: node.right }),
          b: simplifyAst({ type: 'Binary', op: '/', left: l.b, right: node.right }),
        };
      }
    }
    return null;
  }

  function integrateSymbolic(node, v) {
    const n = simplifyAst(node);
    if (!astDependsOn(n, v)) {
      return simplifyAst({ type: 'Binary', op: '*', left: n, right: { type: 'Ident', name: v } });
    }
    if (n.type === 'Ident' && n.name === v) {
      return simplifyAst({ type: 'Binary', op: '/', left: { type: 'Binary', op: '^', left: n, right: numNode(2) }, right: numNode(2) });
    }
    if (n.type === 'Unary' && n.op === '-') {
      return simplifyAst({ type: 'Unary', op: '-', arg: integrateSymbolic(n.arg, v) });
    }
    if (n.type === 'Binary') {
      if (n.op === '+' || n.op === '-') {
        return simplifyAst({
          type: 'Binary',
          op: n.op,
          left: integrateSymbolic(n.left, v),
          right: integrateSymbolic(n.right, v),
        });
      }
      if (n.op === '*') {
        if (!astDependsOn(n.left, v)) {
          return simplifyAst({ type: 'Binary', op: '*', left: n.left, right: integrateSymbolic(n.right, v) });
        }
        if (!astDependsOn(n.right, v)) {
          return simplifyAst({ type: 'Binary', op: '*', left: n.right, right: integrateSymbolic(n.left, v) });
        }
      }
      if (n.op === '/') {
        if (!astDependsOn(n.right, v)) {
          return simplifyAst({ type: 'Binary', op: '/', left: integrateSymbolic(n.left, v), right: n.right });
        }
        if (!astDependsOn(n.left, v)) {
          // c / (a*x + b) -> (c/a) * ln(abs(a*x + b))
          const lin = extractLinear(n.right, v);
          if (lin && !isNum(lin.a, 0)) {
            return simplifyAst({
              type: 'Binary',
              op: '*',
              left: { type: 'Binary', op: '/', left: n.left, right: lin.a },
              right: { type: 'Call', name: 'ln', args: [{ type: 'Call', name: 'abs', args: [n.right] }] },
            });
          }
          // c / x^p -> c * x^(-p)
          if (n.right.type === 'Binary' && n.right.op === '^' && n.right.left.type === 'Ident' && n.right.left.name === v && !astDependsOn(n.right.right, v)) {
            const negExp = simplifyAst({ type: 'Unary', op: '-', arg: n.right.right });
            return integrateSymbolic({ type: 'Binary', op: '*', left: n.left, right: { type: 'Binary', op: '^', left: n.right.left, right: negExp } }, v);
          }
        }
      }
      if (n.op === '^') {
        // (a*x + b)^p
        if (!astDependsOn(n.right, v)) {
          const lin = extractLinear(n.left, v);
          if (lin && !isNum(lin.a, 0)) {
            if (isNum(n.right, -1)) {
              return simplifyAst({
                type: 'Binary',
                op: '/',
                left: { type: 'Call', name: 'ln', args: [{ type: 'Call', name: 'abs', args: [n.left] }] },
                right: lin.a,
              });
            }
            const nextExp = simplifyAst({ type: 'Binary', op: '+', left: n.right, right: numNode(1) });
            return simplifyAst({
              type: 'Binary',
              op: '/',
              left: { type: 'Binary', op: '^', left: n.left, right: nextExp },
              right: { type: 'Binary', op: '*', left: lin.a, right: nextExp },
            });
          }
        }
        // e^(a*x + b)
        if (n.left.type === 'Ident' && n.left.name === 'e') {
          const lin = extractLinear(n.right, v);
          if (lin && !isNum(lin.a, 0)) {
            return simplifyAst({ type: 'Binary', op: '/', left: n, right: lin.a });
          }
        }
      }
    }
    if (n.type === 'Call' && n.args.length === 1) {
      const lin = extractLinear(n.args[0], v);
      if (lin && !isNum(lin.a, 0)) {
        if (n.name === 'exp') {
          return simplifyAst({ type: 'Binary', op: '/', left: n, right: lin.a });
        }
        if (n.name === 'sin') {
          return simplifyAst({
            type: 'Binary',
            op: '/',
            left: { type: 'Unary', op: '-', arg: { type: 'Call', name: 'cos', args: [n.args[0]] } },
            right: lin.a,
          });
        }
        if (n.name === 'cos') {
          return simplifyAst({
            type: 'Binary',
            op: '/',
            left: { type: 'Call', name: 'sin', args: [n.args[0]] },
            right: lin.a,
          });
        }
      }
    }
    throw new Error(`No closed-form antiderivative for '${astToString(n)}' — pass bounds integrate(expr, ${v}, a, b) for numeric integration`);
  }

  function numericIntegrate(fn, a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      throw new Error('Integration bounds must be finite numbers');
    }
    if (a === b) return 0;
    const sign = a > b ? -1 : 1;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);

    // Composite Simpson with N = 200 subintervals + adaptive check on each panel
    function safeF(x) {
      const y = fn(x);
      if (!Number.isFinite(y)) {
        // Nudge slightly inward if singularity at exact endpoint
        const eps = (hi - lo) * 1e-11;
        const nudged = x <= lo + eps ? fn(lo + eps) : (x >= hi - eps ? fn(hi - eps) : NaN);
        if (!Number.isFinite(nudged)) throw new Error('Integrand is undefined on interval');
        return nudged;
      }
      return y;
    }

    function simpsonPanel(x0, x2, f0, f1, f2) {
      return ((x2 - x0) / 6) * (f0 + 4 * f1 + f2);
    }

    let evalCount = 0;
    const MAX_EVALS = 12000;

    function adaptive(x0, x2, f0, f1, f2, whole, tol, depth) {
      const xm = (x0 + x2) * 0.5;
      const xl = (x0 + xm) * 0.5;
      const xr = (xm + x2) * 0.5;
      evalCount += 2;
      const fl = safeF(xl);
      const fr = safeF(xr);
      const left = simpsonPanel(x0, xm, f0, fl, f1);
      const right = simpsonPanel(xm, x2, f1, fr, f2);
      const delta = left + right - whole;
      if (depth <= 0 || evalCount >= MAX_EVALS || Math.abs(delta) <= 15 * tol) {
        return left + right + delta / 15;
      }
      return (
        adaptive(x0, xm, f0, fl, f1, left, tol * 0.5, depth - 1) +
        adaptive(xm, x2, f1, fr, f2, right, tol * 0.5, depth - 1)
      );
    }

    // Split into 16 initial panels to avoid missing oscillatory features
    const panels = 16;
    const step = (hi - lo) / panels;
    let total = 0;
    for (let k = 0; k < panels; k++) {
      const x0 = lo + k * step;
      const x2 = k === panels - 1 ? hi : lo + (k + 1) * step;
      const xm = (x0 + x2) * 0.5;
      const f0 = safeF(x0);
      const f1 = safeF(xm);
      const f2 = safeF(x2);
      const whole = simpsonPanel(x0, x2, f0, f1, f2);
      total += adaptive(x0, x2, f0, f1, f2, whole, 1e-10 / panels, 12);
    }
    return cleanNumber(sign * total);
  }

  // ---------------------------------------------------------------------------
  // Equation Solver (Exact Linear/Quadratic + Hybrid Newton-Bisection)
  // ---------------------------------------------------------------------------
  function extractPolyCoeffs(node, v, scope) {
    // Attempts to extract exact polynomial coefficients [c0, c1, c2] up to degree 2
    if (!astDependsOn(node, v)) {
      const c = evalNumericSilent(node, scope);
      return Number.isFinite(c) ? [c, 0, 0] : null;
    }
    if (node.type === 'Ident' && node.name === v) return [0, 1, 0];
    if (node.type === 'Unary' && node.op === '-') {
      const p = extractPolyCoeffs(node.arg, v, scope);
      return p ? p.map((x) => -x) : null;
    }
    if (node.type === 'Binary') {
      if (node.op === '+' || node.op === '-') {
        const a = extractPolyCoeffs(node.left, v, scope);
        const b = extractPolyCoeffs(node.right, v, scope);
        if (!a || !b) return null;
        const s = node.op === '+' ? 1 : -1;
        return [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
      }
      if (node.op === '*') {
        const a = extractPolyCoeffs(node.left, v, scope);
        const b = extractPolyCoeffs(node.right, v, scope);
        if (!a || !b) return null;
        // Degree check: ensure deg(a) + deg(b) <= 2
        const degA = Math.abs(a[2]) > 1e-12 ? 2 : (Math.abs(a[1]) > 1e-12 ? 1 : 0);
        const degB = Math.abs(b[2]) > 1e-12 ? 2 : (Math.abs(b[1]) > 1e-12 ? 1 : 0);
        if (degA + degB > 2) return null;
        return [
          a[0] * b[0],
          a[0] * b[1] + a[1] * b[0],
          a[0] * b[2] + a[1] * b[1] + a[2] * b[0],
        ];
      }
      if (node.op === '/' && !astDependsOn(node.right, v)) {
        const a = extractPolyCoeffs(node.left, v, scope);
        const d = evalNumericSilent(node.right, scope);
        if (!a || !Number.isFinite(d) || Math.abs(d) < 1e-15) return null;
        return a.map((x) => x / d);
      }
      if (node.op === '^' && !astDependsOn(node.right, v)) {
        const exp = evalNumericSilent(node.right, scope);
        if (!Number.isInteger(exp) || exp < 0 || exp > 2) return null;
        const a = extractPolyCoeffs(node.left, v, scope);
        if (!a) return null;
        if (exp === 0) return [1, 0, 0];
        if (exp === 1) return a;
        // exp === 2: only if linear
        if (Math.abs(a[2]) > 1e-12) return null;
        return [a[0] * a[0], 2 * a[0] * a[1], a[1] * a[1]];
      }
    }
    return null;
  }

  function solveEquationAst(eqAst, varName, scope) {
    const expanded = expandUserFunctions(eqAst, scope);
    const diffAst = expanded.type === 'Equation'
      ? { type: 'Binary', op: '-', left: expanded.left, right: expanded.right }
      : expanded;

    // 1. Exact Linear / Quadratic solver
    const poly = extractPolyCoeffs(diffAst, varName, scope);
    if (poly) {
      const [c, b, a] = poly;
      if (Math.abs(a) < 1e-12) {
        if (Math.abs(b) < 1e-12) {
          if (Math.abs(c) < 1e-12) {
            throw new Error(`Identity: holds for all ${varName}`);
          }
          return { __kind: 'solutions', variable: varName, roots: [] };
        }
        return { __kind: 'solutions', variable: varName, roots: [cleanNumber(-c / b)] };
      }
      const disc = b * b - 4 * a * c;
      if (disc < -1e-10) {
        return { __kind: 'solutions', variable: varName, roots: [] };
      }
      if (Math.abs(disc) <= 1e-10) {
        return { __kind: 'solutions', variable: varName, roots: [cleanNumber(-b / (2 * a))] };
      }
      const sd = Math.sqrt(disc);
      const r1 = cleanNumber((-b - sd) / (2 * a));
      const r2 = cleanNumber((-b + sd) / (2 * a));
      const roots = [r1, r2].sort((x, y) => x - y);
      return { __kind: 'solutions', variable: varName, roots };
    }

    // 2. General bracketed Newton-Raphson + Bisection solver
    const fn = (val) => {
      const localVars = Object.assign(Object.create(null), scope.vars);
      localVars[varName] = val;
      return evalNumericSilent(diffAst, { vars: localVars, fns: scope.fns });
    };

    // Build multi-scale search grid
    const gridSet = new Set();
    for (let x = -20; x <= 20; x += 0.25) gridSet.add(Number(x.toFixed(4)));
    for (let x = -2; x <= 2; x += 0.05) gridSet.add(Number(x.toFixed(4)));
    for (let x = 0.001; x <= 0.1; x += 0.005) gridSet.add(Number(x.toFixed(5)));
    for (let x = -200; x <= 200; x += 2) gridSet.add(x);
    for (const p of [500, 1000, 5000, 10000, -500, -1000, -5000, -10000]) gridSet.add(p);
    const grid = [...gridSet].sort((a, b) => a - b);

    const found = [];
    function addRoot(r) {
      if (!Number.isFinite(r)) return;
      const fr = fn(r);
      if (!Number.isFinite(fr) || Math.abs(fr) > 1e-5) return;
      const cleaned = cleanNumber(r);
      if (!found.some((existing) => Math.abs(existing - cleaned) < 1e-5)) {
        found.push(cleaned);
      }
    }

    function refineBracket(lo, hi, flo, fhi) {
      let a = lo;
      let b = hi;
      let fa = flo;
      let fb = fhi;
      let x = (a + b) * 0.5;
      for (let iter = 0; iter < 60; iter++) {
        const fx = fn(x);
        if (!Number.isFinite(fx)) {
          x = (a + b) * 0.5;
          continue;
        }
        if (Math.abs(fx) < 1e-12 || Math.abs(b - a) < 1e-12) return x;
        if (fa * fx <= 0) {
          b = x;
          fb = fx;
        } else {
          a = x;
          fa = fx;
        }
        // Try Newton step; accept if strictly inside (a, b)
        const h = Math.max(1e-7, Math.abs(x) * 1e-7);
        const fPlus = fn(x + h);
        const fMinus = fn(x - h);
        const df = (fPlus - fMinus) / (2 * h);
        if (Number.isFinite(df) && Math.abs(df) > 1e-14) {
          const nx = x - fx / df;
          if (nx > a && nx < b) {
            x = nx;
            continue;
          }
        }
        x = (a + b) * 0.5;
      }
      return (a + b) * 0.5;
    }

    function newtonFrom(x0) {
      let x = x0;
      for (let iter = 0; iter < 40; iter++) {
        const fx = fn(x);
        if (!Number.isFinite(fx)) return NaN;
        if (Math.abs(fx) < 1e-11) return x;
        const h = Math.max(1e-7, Math.abs(x) * 1e-7);
        const df = (fn(x + h) - fn(x - h)) / (2 * h);
        if (!Number.isFinite(df) || Math.abs(df) < 1e-14) return NaN;
        const step = fx / df;
        if (Math.abs(step) > 1e4) return NaN;
        x -= step;
      }
      return x;
    }

    const vals = grid.map(fn);
    for (let i = 0; i < grid.length; i++) {
      const y = vals[i];
      if (Number.isFinite(y) && Math.abs(y) < 1e-10) {
        addRoot(grid[i]);
      }
      if (i + 1 < grid.length) {
        const y2 = vals[i + 1];
        if (Number.isFinite(y) && Number.isFinite(y2) && y * y2 < 0) {
          const r = refineBracket(grid[i], grid[i + 1], y, y2);
          addRoot(r);
        }
      }
      // Tangent root check: local minimum of |f(x)|
      if (i > 0 && i + 1 < grid.length) {
        const ym = vals[i - 1];
        const yp = vals[i + 1];
        if (Number.isFinite(ym) && Number.isFinite(y) && Number.isFinite(yp)) {
          if (Math.abs(y) < Math.abs(ym) && Math.abs(y) < Math.abs(yp) && Math.abs(y) < 0.5) {
            addRoot(newtonFrom(grid[i]));
          }
        }
      }
    }

    found.sort((a, b) => a - b);
    return { __kind: 'solutions', variable: varName, roots: found };
  }

  // ---------------------------------------------------------------------------
  // Math, Stats, Finance & Linear Algebra Implementations
  // ---------------------------------------------------------------------------
  function factorial(n) {
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      throw new Error('Factorial requires a non-negative integer');
    }
    if (n > MAX_FACTORIAL) {
      throw new Error(`Factorial overflow (max ${MAX_FACTORIAL}!)`);
    }
    let res = 1;
    for (let i = 2; i <= n; i++) res *= i;
    return res;
  }

  function nCr(n, r) {
    if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0) {
      throw new Error('nCr requires non-negative integers');
    }
    if (r < 0 || r > n) return 0;
    const k = Math.min(r, n - r);
    let res = 1;
    for (let i = 1; i <= k; i++) {
      res = (res * (n - k + i)) / i;
    }
    return Math.round(res);
  }

  function nPr(n, r) {
    if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0) {
      throw new Error('nPr requires non-negative integers');
    }
    if (r < 0 || r > n) return 0;
    let res = 1;
    for (let i = 0; i < r; i++) res *= (n - i);
    return res;
  }

  function flattenNumericArgs(args, fnName) {
    const out = [];
    for (const a of args) {
      if (typeof a === 'number') {
        out.push(a);
      } else if (isVector(a)) {
        for (const x of a.data) out.push(x);
      } else if (isMatrix(a)) {
        for (const row of a.data) for (const x of row) out.push(x);
      } else {
        throw new Error(`${fnName}() expects numeric arguments`);
      }
    }
    if (out.length === 0) throw new Error(`${fnName}() requires at least one number`);
    return out;
  }

  function assertNumber(v, label) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`${label} must be a finite number`);
    }
    return v;
  }

  // Matrix & Vector Operations
  function matTranspose(A) {
    if (isVector(A)) return makeMatrix(A.data.map((x) => [x]));
    if (!isMatrix(A)) throw new Error('transpose() requires a matrix');
    const out = Array.from({ length: A.cols }, () => new Array(A.rows));
    for (let i = 0; i < A.rows; i++) {
      for (let j = 0; j < A.cols; j++) out[j][i] = A.data[i][j];
    }
    return makeMatrix(out);
  }

  function matDet(A) {
    if (!isMatrix(A) || A.rows !== A.cols) {
      throw new Error('det() requires a square matrix');
    }
    const n = A.rows;
    const d = A.data;
    if (n === 1) return cleanNumber(d[0][0]);
    if (n === 2) return cleanNumber(d[0][0] * d[1][1] - d[0][1] * d[1][0]);
    if (n === 3) {
      return cleanNumber(
        d[0][0] * (d[1][1] * d[2][2] - d[1][2] * d[2][1]) -
        d[0][1] * (d[1][0] * d[2][2] - d[1][2] * d[2][0]) +
        d[0][2] * (d[1][0] * d[2][1] - d[1][1] * d[2][0])
      );
    }
    // Partial-pivoting Gaussian elimination
    const M = d.map((r) => r.slice());
    let det = 1;
    for (let col = 0; col < n; col++) {
      let pivotRow = col;
      let maxAbs = Math.abs(M[col][col]);
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > maxAbs) {
          maxAbs = Math.abs(M[r][col]);
          pivotRow = r;
        }
      }
      if (maxAbs < 1e-13) return 0;
      if (pivotRow !== col) {
        const tmp = M[col];
        M[col] = M[pivotRow];
        M[pivotRow] = tmp;
        det = -det;
      }
      const pivot = M[col][col];
      det *= pivot;
      for (let r = col + 1; r < n; r++) {
        const factor = M[r][col] / pivot;
        for (let c = col + 1; c < n; c++) {
          M[r][c] -= factor * M[col][c];
        }
      }
    }
    return cleanNumber(det);
  }

  function matInv(A) {
    if (!isMatrix(A) || A.rows !== A.cols) {
      throw new Error('inv() requires a square matrix');
    }
    const n = A.rows;
    const aug = A.data.map((r, i) => [
      ...r,
      ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
    ]);
    for (let col = 0; col < n; col++) {
      let pivotRow = col;
      let maxAbs = Math.abs(aug[col][col]);
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(aug[r][col]) > maxAbs) {
          maxAbs = Math.abs(aug[r][col]);
          pivotRow = r;
        }
      }
      if (maxAbs < 1e-12) throw new Error('Matrix is singular (det = 0)');
      if (pivotRow !== col) {
        const tmp = aug[col];
        aug[col] = aug[pivotRow];
        aug[pivotRow] = tmp;
      }
      const pivot = aug[col][col];
      for (let c = 0; c < 2 * n; c++) aug[col][c] /= pivot;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = aug[r][col];
        if (factor === 0) continue;
        for (let c = 0; c < 2 * n; c++) {
          aug[r][c] -= factor * aug[col][c];
        }
      }
    }
    return makeMatrix(aug.map((r) => r.slice(n).map(cleanNumber)));
  }

  function matLinSolve(A, b) {
    if (!isMatrix(A) || A.rows !== A.cols) {
      throw new Error('linsolve(A, b) requires a square matrix A');
    }
    const n = A.rows;
    let rhs;
    if (isVector(b)) {
      rhs = b.data.slice();
    } else if (isMatrix(b) && b.cols === 1) {
      rhs = b.data.map((r) => r[0]);
    } else if (isMatrix(b) && b.rows === 1) {
      rhs = b.data[0].slice();
    } else {
      throw new Error('linsolve(A, b) requires vector b');
    }
    if (rhs.length !== n) {
      throw new Error(`Dimension mismatch in linsolve: A is ${n}x${n} but b has length ${rhs.length}`);
    }
    const M = A.data.map((r, i) => [...r, rhs[i]]);
    for (let col = 0; col < n; col++) {
      let pivotRow = col;
      let maxAbs = Math.abs(M[col][col]);
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > maxAbs) {
          maxAbs = Math.abs(M[r][col]);
          pivotRow = r;
        }
      }
      if (maxAbs < 1e-12) throw new Error('Linear system has no unique solution (singular matrix)');
      if (pivotRow !== col) {
        const tmp = M[col];
        M[col] = M[pivotRow];
        M[pivotRow] = tmp;
      }
      const pivot = M[col][col];
      for (let r = col + 1; r < n; r++) {
        const factor = M[r][col] / pivot;
        for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
      }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let sum = M[r][n];
      for (let c = r + 1; c < n; c++) sum -= M[r][c] * x[c];
      x[r] = cleanNumber(sum / M[r][r]);
    }
    return makeVector(x);
  }

  function matMul(A, B) {
    if (isMatrix(A) && isMatrix(B)) {
      if (A.cols !== B.rows) {
        throw new Error(`Matrix dimension mismatch: ${A.rows}x${A.cols} * ${B.rows}x${B.cols}`);
      }
      const out = Array.from({ length: A.rows }, () => new Array(B.cols).fill(0));
      for (let i = 0; i < A.rows; i++) {
        for (let k = 0; k < A.cols; k++) {
          const aik = A.data[i][k];
          for (let j = 0; j < B.cols; j++) {
            out[i][j] += aik * B.data[k][j];
          }
        }
      }
      return makeMatrix(out.map((r) => r.map(cleanNumber)));
    }
    if (isMatrix(A) && isVector(B)) {
      if (A.cols !== B.data.length) {
        throw new Error(`Dimension mismatch: ${A.rows}x${A.cols} * vec(${B.data.length})`);
      }
      const out = new Array(A.rows).fill(0);
      for (let i = 0; i < A.rows; i++) {
        for (let j = 0; j < A.cols; j++) out[i] += A.data[i][j] * B.data[j];
      }
      return makeVector(out.map(cleanNumber));
    }
    if (isVector(A) && isMatrix(B)) {
      if (A.data.length !== B.rows) {
        throw new Error(`Dimension mismatch: vec(${A.data.length}) * ${B.rows}x${B.cols}`);
      }
      const out = new Array(B.cols).fill(0);
      for (let j = 0; j < B.cols; j++) {
        for (let i = 0; i < B.rows; i++) out[j] += A.data[i] * B.data[i][j];
      }
      return makeVector(out.map(cleanNumber));
    }
    throw new Error('Incompatible operands for multiplication');
  }

  function matPow(A, n) {
    if (!isMatrix(A) || A.rows !== A.cols) throw new Error('Matrix power requires a square matrix');
    if (!Number.isInteger(n)) throw new Error('Matrix power requires an integer exponent');
    if (n === 0) {
      const id = Array.from({ length: A.rows }, (_, i) => Array.from({ length: A.rows }, (_, j) => (i === j ? 1 : 0)));
      return makeMatrix(id);
    }
    let base = n < 0 ? matInv(A) : A;
    let exp = Math.abs(n);
    let res = null;
    while (exp > 0) {
      if (exp & 1) res = res ? matMul(res, base) : base;
      exp >>= 1;
      if (exp > 0) base = matMul(base, base);
    }
    return res;
  }

  function toVecArray(v, fnName) {
    if (isVector(v)) return v.data;
    if (isMatrix(v) && v.rows === 1) return v.data[0];
    if (isMatrix(v) && v.cols === 1) return v.data.map((r) => r[0]);
    throw new Error(`${fnName}() requires vector arguments`);
  }

  // ---------------------------------------------------------------------------
  // Evaluator
  // ---------------------------------------------------------------------------
  function evalAst(node, scope, depth = 0) {
    if (depth > MAX_DEPTH) throw new Error('Evaluation recursion limit exceeded');
    if (!node) throw new Error('Empty expression');

    switch (node.type) {
      case 'Number':
        return node.value;

      case 'Ident': {
        const name = node.name;
        if (FORBIDDEN_NAMES.has(name)) throw new Error(`Forbidden identifier: ${name}`);
        if (scope && Object.prototype.hasOwnProperty.call(scope.vars, name)) {
          return scope.vars[name];
        }
        if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) {
          return CONSTANTS[name];
        }
        throw new Error(`Undefined variable '${name}'`);
      }

      case 'Array': {
        const vals = node.items.map((it) => evalAst(it, scope, depth + 1));
        if (vals.length > 0 && vals.every((v) => isVector(v))) {
          return makeMatrix(vals.map((v) => v.data));
        }
        if (vals.every((v) => typeof v === 'number')) {
          return makeVector(vals);
        }
        throw new Error('Matrix/vector entries must be numbers or equal-length rows');
      }

      case 'Unary': {
        const v = evalAst(node.arg, scope, depth + 1);
        if (node.op === '+') return v;
        if (typeof v === 'number') return cleanZero(-v);
        if (isVector(v)) return makeVector(v.data.map((x) => -x));
        if (isMatrix(v)) return makeMatrix(v.data.map((r) => r.map((x) => -x)));
        throw new Error('Cannot negate this value');
      }

      case 'Postfix': {
        const v = assertNumber(evalAst(node.arg, scope, depth + 1), `Operand of '${node.op}'`);
        if (node.op === '!') return factorial(v);
        if (node.op === '%') return cleanZero(v / 100);
        throw new Error(`Unknown postfix operator '${node.op}'`);
      }

      case 'Binary': {
        const L = evalAst(node.left, scope, depth + 1);
        const R = evalAst(node.right, scope, depth + 1);
        const op = node.op;

        if (typeof L === 'number' && typeof R === 'number') {
          let out;
          if (op === '+') out = L + R;
          else if (op === '-') out = L - R;
          else if (op === '*') out = L * R;
          else if (op === '/') {
            if (R === 0) throw new Error('Division by zero');
            out = L / R;
          } else if (op === '^') {
            out = Math.pow(L, R);
            if (Number.isNaN(out)) throw new Error('Invalid power domain (negative base with fractional exponent)');
          }
          if (!Number.isFinite(out)) throw new Error('Numeric overflow');
          return cleanZero(out);
        }

        // Vector & Matrix arithmetic
        if (op === '+' || op === '-') {
          const s = op === '+' ? 1 : -1;
          if (isVector(L) && isVector(R)) {
            if (L.data.length !== R.data.length) throw new Error('Vector dimension mismatch');
            return makeVector(L.data.map((x, idx) => x + s * R.data[idx]));
          }
          if (isMatrix(L) && isMatrix(R)) {
            if (L.rows !== R.rows || L.cols !== R.cols) throw new Error('Matrix dimension mismatch');
            return makeMatrix(L.data.map((row, i) => row.map((x, j) => x + s * R.data[i][j])));
          }
          throw new Error(`Cannot apply '${op}' to incompatible types`);
        }

        if (op === '*') {
          if (typeof L === 'number' && isVector(R)) return makeVector(R.data.map((x) => L * x));
          if (isVector(L) && typeof R === 'number') return makeVector(L.data.map((x) => x * R));
          if (typeof L === 'number' && isMatrix(R)) return makeMatrix(R.data.map((r) => r.map((x) => L * x)));
          if (isMatrix(L) && typeof R === 'number') return makeMatrix(L.data.map((r) => r.map((x) => x * R)));
          return matMul(L, R);
        }

        if (op === '/') {
          if (typeof R === 'number') {
            if (R === 0) throw new Error('Division by zero');
            if (isVector(L)) return makeVector(L.data.map((x) => x / R));
            if (isMatrix(L)) return makeMatrix(L.data.map((r) => r.map((x) => x / R)));
          }
          throw new Error('Matrix/vector division only supports scalar divisor');
        }

        if (op === '^') {
          if (isMatrix(L) && typeof R === 'number') return matPow(L, R);
          throw new Error('Unsupported power operands');
        }

        throw new Error(`Unsupported binary operator '${op}'`);
      }

      case 'Call':
        return evalCall(node, scope, depth + 1);

      case 'Equation': {
        // Standalone equation at top level -> solve for single free variable if present
        const free = [...collectFreeVars(node, scope)];
        if (free.length === 1) {
          return solveEquationAst(node, free[0], scope);
        }
        throw new Error('Use solve(lhs = rhs, x) to solve equations with multiple variables');
      }

      default:
        throw new Error(`Unsupported AST node '${node.type}'`);
    }
  }

  function unwrapSymbolicOrAst(argNode, scope) {
    // Allow passing an inner symbolic call like diff(diff(x^4, x), x) or stored symbolic variable
    if (argNode.type === 'Call' && SYMBOLIC_CMDS.has(argNode.name)) {
      const inner = evalCall(argNode, scope, 1);
      if (isSymbolic(inner)) return inner.ast;
      if (typeof inner === 'number') return numNode(inner);
    }
    if (argNode.type === 'Ident' && scope && isSymbolic(scope.vars[argNode.name])) {
      return scope.vars[argNode.name].ast;
    }
    return expandUserFunctions(argNode, scope);
  }

  function evalCall(node, scope, depth) {
    const fn = node.name;
    if (FORBIDDEN_NAMES.has(fn)) throw new Error(`Forbidden function: ${fn}`);

    // --- Symbolic / Special-Form Commands (do NOT eagerly evaluate symbolic args!) ---
    if (fn === 'diff' || fn === 'derivative') {
      if (node.args.length < 1 || node.args.length > 3) {
        throw new Error('Usage: diff(expr, var="x", optionalPoint)');
      }
      const exprAst = unwrapSymbolicOrAst(node.args[0], scope);
      let varName = 'x';
      if (node.args.length >= 2) {
        if (node.args[1].type !== 'Ident') throw new Error('Second argument of diff() must be a variable name');
        varName = node.args[1].name;
      }
      const derivAst = simplifyAst(differentiateAst(exprAst, varName));
      if (node.args.length === 3) {
        const pt = assertNumber(evalAst(node.args[2], scope, depth + 1), 'Evaluation point');
        const localVars = Object.assign(Object.create(null), scope.vars);
        localVars[varName] = pt;
        return cleanNumber(evalAst(derivAst, { vars: localVars, fns: scope.fns }, depth + 1));
      }
      return makeSymbolic(derivAst);
    }

    if (fn === 'simplify') {
      if (node.args.length !== 1) throw new Error('Usage: simplify(expr)');
      const exprAst = unwrapSymbolicOrAst(node.args[0], scope);
      return makeSymbolic(exprAst);
    }

    if (fn === 'integrate' || fn === 'int') {
      if (node.args.length < 1 || node.args.length > 4) {
        throw new Error('Usage: integrate(expr, var, a, b) or integrate(expr, var)');
      }
      const exprAst = unwrapSymbolicOrAst(node.args[0], scope);
      if (node.args.length === 1) {
        return makeSymbolic(integrateSymbolic(exprAst, 'x'));
      }
      if (node.args.length === 2) {
        if (node.args[1].type !== 'Ident') throw new Error('Second argument of integrate() must be a variable name');
        return makeSymbolic(integrateSymbolic(exprAst, node.args[1].name));
      }
      let varName = 'x';
      let aNode;
      let bNode;
      if (node.args.length === 3) {
        aNode = node.args[1];
        bNode = node.args[2];
      } else {
        if (node.args[1].type !== 'Ident') throw new Error('Second argument of integrate(expr, var, a, b) must be a variable name');
        varName = node.args[1].name;
        aNode = node.args[2];
        bNode = node.args[3];
      }
      const a = assertNumber(evalAst(aNode, scope, depth + 1), 'Lower bound');
      const b = assertNumber(evalAst(bNode, scope, depth + 1), 'Upper bound');
      return numericIntegrate((val) => {
        const localVars = Object.assign(Object.create(null), scope.vars);
        localVars[varName] = val;
        return evalNumericSilent(exprAst, { vars: localVars, fns: scope.fns });
      }, a, b);
    }

    if (fn === 'solve') {
      if (node.args.length < 1 || node.args.length > 2) {
        throw new Error('Usage: solve(lhs = rhs, var="x")');
      }
      const eqAst = expandUserFunctions(node.args[0], scope);
      let varName = 'x';
      if (node.args.length === 2) {
        if (node.args[1].type !== 'Ident') throw new Error('Second argument of solve() must be a variable name');
        varName = node.args[1].name;
      } else {
        const free = [...collectFreeVars(eqAst, scope)];
        if (free.length === 1) varName = free[0];
      }
      return solveEquationAst(eqAst, varName, scope);
    }

    // --- Evaluate arguments eagerly for normal functions ---
    const args = node.args.map((a) => evalAst(a, scope, depth + 1));

    // Single-arg standard math functions
    if (Object.prototype.hasOwnProperty.call(SINGLE_ARG_MATH_FNS, fn)) {
      if (args.length !== 1) throw new Error(`${fn}() expects 1 argument`);
      const x = assertNumber(args[0], `${fn} argument`);
      const out = SINGLE_ARG_MATH_FNS[fn](x);
      if (!Number.isFinite(out)) throw new Error(`Domain error in ${fn}(${formatNumber(x)})`);
      return cleanZero(out);
    }

    switch (fn) {
      case 'log': {
        if (args.length === 1) {
          const x = assertNumber(args[0], 'log argument');
          if (x <= 0) throw new Error('Domain error in log(): argument must be > 0');
          return cleanZero(Math.log(x));
        }
        if (args.length === 2) {
          const x = assertNumber(args[0], 'log argument');
          const base = assertNumber(args[1], 'log base');
          if (x <= 0 || base <= 0 || base === 1) throw new Error('Domain error in log(x, base)');
          return cleanZero(Math.log(x) / Math.log(base));
        }
        throw new Error('log() expects 1 or 2 arguments');
      }
      case 'round': {
        if (args.length < 1 || args.length > 2) throw new Error('round(x, digits=0)');
        const x = assertNumber(args[0], 'round argument');
        const d = args.length === 2 ? assertNumber(args[1], 'round digits') : 0;
        const f = Math.pow(10, Math.round(d));
        return cleanZero(Math.round(x * f) / f);
      }
      case 'mod': {
        if (args.length !== 2) throw new Error('mod(a, b) expects 2 arguments');
        const a = assertNumber(args[0], 'mod a');
        const b = assertNumber(args[1], 'mod b');
        if (b === 0) throw new Error('Division by zero in mod()');
        return cleanZero(((a % b) + b) % b);
      }
      case 'min': {
        const nums = flattenNumericArgs(args, 'min');
        return Math.min(...nums);
      }
      case 'max': {
        const nums = flattenNumericArgs(args, 'max');
        return Math.max(...nums);
      }
      case 'nCr':
      case 'comb': {
        if (args.length !== 2) throw new Error(`${fn}(n, r) expects 2 arguments`);
        return nCr(assertNumber(args[0], 'n'), assertNumber(args[1], 'r'));
      }
      case 'nPr':
      case 'perm': {
        if (args.length !== 2) throw new Error(`${fn}(n, r) expects 2 arguments`);
        return nPr(assertNumber(args[0], 'n'), assertNumber(args[1], 'r'));
      }
      case 'fact':
      case 'factorial': {
        if (args.length !== 1) throw new Error(`${fn}(n) expects 1 argument`);
        return factorial(assertNumber(args[0], 'n'));
      }
      case 'sum': {
        const nums = flattenNumericArgs(args, 'sum');
        return cleanNumber(nums.reduce((a, b) => a + b, 0));
      }
      case 'mean':
      case 'avg': {
        const nums = flattenNumericArgs(args, fn);
        return cleanNumber(nums.reduce((a, b) => a + b, 0) / nums.length);
      }
      case 'var': {
        const nums = flattenNumericArgs(args, 'var');
        if (nums.length < 2) return 0;
        const m = nums.reduce((a, b) => a + b, 0) / nums.length;
        const ss = nums.reduce((acc, x) => acc + (x - m) * (x - m), 0);
        return cleanNumber(ss / (nums.length - 1));
      }
      case 'varp': {
        const nums = flattenNumericArgs(args, 'varp');
        const m = nums.reduce((a, b) => a + b, 0) / nums.length;
        const ss = nums.reduce((acc, x) => acc + (x - m) * (x - m), 0);
        return cleanNumber(ss / nums.length);
      }
      case 'std': {
        const nums = flattenNumericArgs(args, 'std');
        if (nums.length < 2) return 0;
        const m = nums.reduce((a, b) => a + b, 0) / nums.length;
        const ss = nums.reduce((acc, x) => acc + (x - m) * (x - m), 0);
        return cleanNumber(Math.sqrt(ss / (nums.length - 1)));
      }
      case 'stdp': {
        const nums = flattenNumericArgs(args, 'stdp');
        const m = nums.reduce((a, b) => a + b, 0) / nums.length;
        const ss = nums.reduce((acc, x) => acc + (x - m) * (x - m), 0);
        return cleanNumber(Math.sqrt(ss / nums.length));
      }
      case 'median': {
        const nums = flattenNumericArgs(args, 'median').slice().sort((a, b) => a - b);
        const mid = Math.floor(nums.length / 2);
        return nums.length % 2 === 1 ? nums[mid] : cleanNumber((nums[mid - 1] + nums[mid]) / 2);
      }

      // --- Finance / BI Accounting & Econ Helpers ---
      case 'npv': {
        if (args.length < 2) throw new Error('npv(rate, cf0, cf1, ...) expects rate and cash flows');
        const rate = assertNumber(args[0], 'rate');
        if (rate <= -1) throw new Error('Discount rate must be > -1');
        const cfs = flattenNumericArgs(args.slice(1), 'npv');
        let total = 0;
        for (let t = 0; t < cfs.length; t++) {
          total += cfs[t] / Math.pow(1 + rate, t);
        }
        return cleanNumber(total);
      }
      case 'irr': {
        const cfs = flattenNumericArgs(args, 'irr');
        if (cfs.length < 2) throw new Error('irr(cf0, cf1, ...) requires at least 2 cash flows');
        const npvAt = (r) => {
          let sum = 0;
          for (let t = 0; t < cfs.length; t++) sum += cfs[t] / Math.pow(1 + r, t);
          return sum;
        };
        const dNpvAt = (r) => {
          let sum = 0;
          for (let t = 1; t < cfs.length; t++) sum -= (t * cfs[t]) / Math.pow(1 + r, t + 1);
          return sum;
        };
        let r = 0.1;
        for (let iter = 0; iter < 80; iter++) {
          const f = npvAt(r);
          if (Math.abs(f) < 1e-10) return cleanNumber(r);
          const df = dNpvAt(r);
          if (!Number.isFinite(df) || Math.abs(df) < 1e-14) break;
          const next = r - f / df;
          if (next <= -0.999) r = (r - 0.99) * 0.5;
          else r = next;
        }
        if (Math.abs(npvAt(r)) < 1e-5) return cleanNumber(r);
        throw new Error('IRR did not converge for these cash flows');
      }
      case 'pv': {
        if (args.length < 3 || args.length > 4) throw new Error('pv(rate, n, pmt, fv=0)');
        const r = assertNumber(args[0], 'rate');
        const n = assertNumber(args[1], 'n');
        const pmt = assertNumber(args[2], 'pmt');
        const fv = args.length === 4 ? assertNumber(args[3], 'fv') : 0;
        if (Math.abs(r) < 1e-12) return cleanNumber(pmt * n + fv);
        const factor = Math.pow(1 + r, -n);
        return cleanNumber(pmt * ((1 - factor) / r) + fv * factor);
      }
      case 'fv': {
        if (args.length < 3 || args.length > 4) throw new Error('fv(rate, n, pmt, pv=0)');
        const r = assertNumber(args[0], 'rate');
        const n = assertNumber(args[1], 'n');
        const pmt = assertNumber(args[2], 'pmt');
        const pv = args.length === 4 ? assertNumber(args[3], 'pv') : 0;
        if (Math.abs(r) < 1e-12) return cleanNumber(pv + pmt * n);
        const growth = Math.pow(1 + r, n);
        return cleanNumber(pv * growth + pmt * ((growth - 1) / r));
      }
      case 'pmt': {
        if (args.length < 3 || args.length > 4) throw new Error('pmt(rate, n, pv, fv=0)');
        const r = assertNumber(args[0], 'rate');
        const n = assertNumber(args[1], 'n');
        const pv = assertNumber(args[2], 'pv');
        const fv = args.length === 4 ? assertNumber(args[3], 'fv') : 0;
        if (n === 0) throw new Error('Number of periods n cannot be 0');
        if (Math.abs(r) < 1e-12) return cleanNumber((pv - fv) / n);
        const factor = Math.pow(1 + r, -n);
        return cleanNumber(((pv - fv * factor) * r) / (1 - factor));
      }
      case 'cagr': {
        if (args.length !== 3) throw new Error('cagr(start, end, n) expects 3 arguments');
        const start = assertNumber(args[0], 'start');
        const end = assertNumber(args[1], 'end');
        const n = assertNumber(args[2], 'n');
        if (start <= 0 || end < 0 || n <= 0) throw new Error('cagr() requires start > 0, end >= 0, n > 0');
        return cleanNumber(Math.pow(end / start, 1 / n) - 1);
      }
      case 'gini': {
        const nums = flattenNumericArgs(args, 'gini').slice().sort((a, b) => a - b);
        if (nums.some((x) => x < 0)) throw new Error('gini() requires non-negative values');
        const n = nums.length;
        const total = nums.reduce((a, b) => a + b, 0);
        if (total === 0) return 0;
        let weighted = 0;
        for (let i = 0; i < n; i++) {
          weighted += (2 * (i + 1) - n - 1) * nums[i];
        }
        return cleanNumber(weighted / (n * total));
      }
      case 'elast': {
        if (args.length !== 4) throw new Error('elast(dq, dp, q, p) expects 4 arguments');
        const dq = assertNumber(args[0], 'dq');
        const dp = assertNumber(args[1], 'dp');
        const q = assertNumber(args[2], 'q');
        const p = assertNumber(args[3], 'p');
        if (dp === 0 || q === 0) throw new Error('dp and q must be non-zero in elast()');
        return cleanNumber((dq / dp) * (p / q));
      }

      // --- Matrix / Linear Algebra ---
      case 'transpose':
      case 'T':
        if (args.length !== 1) throw new Error('transpose(A) expects 1 argument');
        return matTranspose(args[0]);
      case 'det':
        if (args.length !== 1) throw new Error('det(A) expects 1 argument');
        return matDet(args[0]);
      case 'inv':
        if (args.length !== 1) throw new Error('inv(A) expects 1 argument');
        return matInv(args[0]);
      case 'dot': {
        if (args.length !== 2) throw new Error('dot(u, v) expects 2 vectors');
        const u = toVecArray(args[0], 'dot');
        const v = toVecArray(args[1], 'dot');
        if (u.length !== v.length) throw new Error('dot(u, v) requires vectors of equal length');
        let s = 0;
        for (let i = 0; i < u.length; i++) s += u[i] * v[i];
        return cleanNumber(s);
      }
      case 'norm': {
        if (args.length < 1 || args.length > 2) throw new Error('norm(v, p=2)');
        const p = args.length === 2 ? assertNumber(args[1], 'p') : 2;
        if (p <= 0) throw new Error('Norm order p must be > 0');
        const nums = isMatrix(args[0])
          ? flattenNumericArgs([args[0]], 'norm')
          : toVecArray(args[0], 'norm');
        const sum = nums.reduce((acc, x) => acc + Math.pow(Math.abs(x), p), 0);
        return cleanNumber(Math.pow(sum, 1 / p));
      }
      case 'linsolve':
        if (args.length !== 2) throw new Error('linsolve(A, b) expects 2 arguments');
        return matLinSolve(args[0], args[1]);
      case 'eye': {
        if (args.length !== 1) throw new Error('eye(n) expects 1 integer');
        const n = assertNumber(args[0], 'n');
        if (!Number.isInteger(n) || n < 1 || n > MAX_MATRIX_DIM) throw new Error(`eye(n): n must be 1..${MAX_MATRIX_DIM}`);
        return makeMatrix(Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
      }
      case 'zeros': {
        if (args.length < 1 || args.length > 2) throw new Error('zeros(rows, cols)');
        const r = assertNumber(args[0], 'rows');
        const c = args.length === 2 ? assertNumber(args[1], 'cols') : r;
        if (!Number.isInteger(r) || !Number.isInteger(c) || r < 1 || c < 1 || r > MAX_MATRIX_DIM || c > MAX_MATRIX_DIM) {
          throw new Error(`zeros(): dimensions must be 1..${MAX_MATRIX_DIM}`);
        }
        return makeMatrix(Array.from({ length: r }, () => new Array(c).fill(0)));
      }
      case 'trace': {
        if (args.length !== 1 || !isMatrix(args[0]) || args[0].rows !== args[0].cols) {
          throw new Error('trace(A) requires a square matrix');
        }
        let s = 0;
        for (let i = 0; i < args[0].rows; i++) s += args[0].data[i][i];
        return cleanNumber(s);
      }
      default:
        break;
    }

    // User-defined function call
    if (scope && scope.fns && Object.prototype.hasOwnProperty.call(scope.fns, fn)) {
      const def = scope.fns[fn];
      if (args.length !== def.params.length) {
        throw new Error(`${fn}() expects ${def.params.length} argument(s), got ${args.length}`);
      }
      const localVars = Object.assign(Object.create(null), scope.vars);
      for (let i = 0; i < def.params.length; i++) {
        localVars[def.params[i]] = args[i];
      }
      return evalAst(def.ast, { vars: localVars, fns: scope.fns }, depth + 1);
    }

    throw new Error(`Unknown function '${fn}'`);
  }

  function evalNumericSilent(ast, scope) {
    try {
      const v = evalAst(ast, scope, 0);
      return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    } catch {
      return NaN;
    }
  }

  // ---------------------------------------------------------------------------
  // Line & Notebook Evaluation API
  // ---------------------------------------------------------------------------
  function stripLineComment(line) {
    let s = String(line ?? '');
    const hashIdx = s.indexOf('#');
    if (hashIdx >= 0) s = s.slice(0, hashIdx);
    const slashIdx = s.indexOf('//');
    if (slashIdx >= 0) s = s.slice(0, slashIdx);
    return s.trim();
  }

  function evaluateLine(rawLine, inputScope) {
    const scope = ensureScope(inputScope);
    const input = String(rawLine ?? '');
    const cleaned = stripLineComment(input);
    if (!cleaned) {
      return {
        ok: true,
        skipped: true,
        input,
        value: null,
        formatted: '',
        latex: '',
        symbolic: null,
        error: null,
        scope,
      };
    }

    try {
      const ast = parseExpression(cleaned, scope);

      // 1. Check for Function Definition: f(x, y) = expr
      if (
        ast.type === 'Equation' &&
        ast.left.type === 'Call' &&
        !BUILTIN_FN_NAMES.has(ast.left.name) &&
        ast.left.args.length >= 1 &&
        ast.left.args.every((a) => a.type === 'Ident')
      ) {
        const fnName = ast.left.name;
        assertSafeIdent(fnName);
        const params = ast.left.args.map((a) => {
          assertSafeIdent(a.name);
          return a.name;
        });
        const simplifiedBody = simplifyAst(ast.right);
        scope.fns[fnName] = { params, ast: simplifiedBody, raw: astToString(simplifiedBody) };
        const sig = `${fnName}(${params.join(', ')}) = ${astToString(simplifiedBody)}`;
        const tex = `${identToLatex(fnName)}\\left(${params.map(identToLatex).join(',\\; ')}\\right) = ${toLatex(simplifiedBody)}`;
        return {
          ok: true,
          input,
          value: makeSymbolic(simplifiedBody),
          formatted: sig,
          latex: tex,
          symbolic: astToString(simplifiedBody),
          assigned: fnName,
          error: null,
          scope,
        };
      }

      // 2. Check for Variable Assignment: a = expr
      if (ast.type === 'Equation' && ast.left.type === 'Ident') {
        const varName = ast.left.name;
        assertSafeIdent(varName);
        const val = evalAst(ast.right, scope, 0);
        scope.vars[varName] = val;
        if (typeof val === 'number' || isVector(val) || isMatrix(val) || isSymbolic(val)) {
          scope.vars.ans = val;
        }
        const formattedVal = formatValue(val);
        return {
          ok: true,
          input,
          value: isSolutions(val) ? val.roots : val,
          formatted: `${varName} = ${formattedVal}`,
          latex: `${identToLatex(varName)} = ${valueToLatex(val)}`,
          symbolic: isSymbolic(val) ? val.text : null,
          roots: isSolutions(val) ? val.roots : undefined,
          assigned: varName,
          error: null,
          scope,
        };
      }

      // 3. Regular Evaluation (expression, symbolic command, or standalone equation)
      const val = evalAst(ast, scope, 0);
      if (typeof val === 'number' || isVector(val) || isMatrix(val) || isSymbolic(val)) {
        scope.vars.ans = val;
      } else if (isSolutions(val) && val.roots.length > 0) {
        scope.vars.ans = val.roots.length === 1 ? val.roots[0] : makeVector(val.roots);
      }

      return {
        ok: true,
        input,
        value: isSolutions(val) ? val.roots : val,
        formatted: formatValue(val),
        latex: valueToLatex(val),
        symbolic: isSymbolic(val) ? val.text : null,
        roots: isSolutions(val) ? val.roots : undefined,
        error: null,
        scope,
      };
    } catch (err) {
      return {
        ok: false,
        input,
        value: null,
        formatted: '',
        latex: '',
        symbolic: null,
        error: err && err.message ? String(err.message) : 'Invalid expression',
        scope,
      };
    }
  }

  function evaluateNotebook(text, initialScope) {
    const scope = ensureScope(initialScope);
    const rawLines = String(text ?? '').split(/\r?\n/);
    const lines = [];
    let lastResult = null;
    let allOk = true;
    const summaryParts = [];

    for (let i = 0; i < rawLines.length; i++) {
      const res = evaluateLine(rawLines[i], scope);
      const entry = { lineNumber: i + 1, ...res };
      lines.push(entry);
      if (!res.skipped) {
        if (!res.ok) {
          allOk = false;
        } else {
          lastResult = entry;
          summaryParts.push(`${res.input.trim()} => ${res.formatted}`);
        }
      }
    }

    return {
      ok: allOk,
      lines,
      scope,
      lastResult,
      summary: summaryParts.join(' | '),
    };
  }

  // ---------------------------------------------------------------------------
  // Answer Equivalence Checker
  // ---------------------------------------------------------------------------
  function cleanAnswerInput(raw) {
    let s = String(raw ?? '').trim();
    // Strip wrapping LaTeX math delimiters
    s = s.replace(/^\$\$|\$\$$/g, '').replace(/^\$|\$$/g, '').replace(/^\\\(|\\\)$/g, '').trim();
    // Strip LaTeX thin spaces `\,` and `\ ` between digits
    s = s.replace(/\\[,;! ]/g, '');
    // Strip simple \frac{a}{b} -> ((a)/(b)) for expected strings sourced from markdown
    for (let k = 0; k < 4 && s.includes('\\frac'); k++) {
      s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))');
    }
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)');
    s = s.replace(/\\(sin|cos|tan|ln|log|exp|pi)\b/g, '$1');
    s = s.replace(/\\cdot/g, '*').replace(/\\times/g, '*');
    // Collapse Norwegian thousand spaces between digits (e.g. `215 000` -> `215000`)
    s = s.replace(/(\d) (\d{3})(?=\D|$)/g, '$1$2');
    s = s.replace(/(\d) (\d{3})(?=\D|$)/g, '$1$2');
    return s.trim();
  }

  function closeEnough(a, b, tol, absTol) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    const diff = Math.abs(a - b);
    const bound = Math.max(absTol, Math.abs(b) * tol);
    return diff <= bound;
  }

  function valuesEquivalent(uVal, eVal, tol, absTol) {
    if (typeof uVal === 'number' && typeof eVal === 'number') {
      return closeEnough(uVal, eVal, tol, absTol);
    }
    if (isVector(uVal) && isVector(eVal)) {
      return uVal.data.length === eVal.data.length && uVal.data.every((x, i) => closeEnough(x, eVal.data[i], tol, absTol));
    }
    if (isMatrix(uVal) && isMatrix(eVal)) {
      if (uVal.rows !== eVal.rows || uVal.cols !== eVal.cols) return false;
      for (let i = 0; i < uVal.rows; i++) {
        for (let j = 0; j < uVal.cols; j++) {
          if (!closeEnough(uVal.data[i][j], eVal.data[i][j], tol, absTol)) return false;
        }
      }
      return true;
    }
    if (isSolutions(uVal) && isSolutions(eVal)) {
      if (uVal.roots.length !== eVal.roots.length) return false;
      return uVal.roots.every((x, i) => closeEnough(x, eVal.roots[i], tol, absTol));
    }
    if (isSolutions(uVal) && uVal.roots.length === 1 && typeof eVal === 'number') {
      return closeEnough(uVal.roots[0], eVal, tol, absTol);
    }
    if (isSolutions(eVal) && eVal.roots.length === 1 && typeof uVal === 'number') {
      return closeEnough(uVal, eVal.roots[0], tol, absTol);
    }
    return false;
  }

  function unwrapAssignmentEq(ast) {
    if (ast.type === 'Equation' && ast.left.type === 'Ident') {
      return { varName: ast.left.name, expr: ast.right };
    }
    return { varName: null, expr: ast };
  }

  function checkEquivalent(userInput, expectedStr, opts = {}) {
    const tol = typeof opts.tol === 'number' && opts.tol >= 0 ? opts.tol : 0.02;
    const absTol = typeof opts.absTol === 'number' && opts.absTol >= 0 ? opts.absTol : 1e-4;
    const scope = ensureScope(opts.scope);

    const uClean = cleanAnswerInput(userInput);
    const eClean = cleanAnswerInput(expectedStr);
    if (!uClean || !eClean) {
      return { ok: false, equivalent: false, error: 'Empty input or expected answer' };
    }

    let uAst;
    let eAst;
    try {
      uAst = expandUserFunctions(parseExpression(uClean, scope), scope);
    } catch (err) {
      return { ok: false, equivalent: false, error: `Could not parse input: ${err.message}` };
    }
    try {
      eAst = expandUserFunctions(parseExpression(eClean, scope), scope);
    } catch (err) {
      return { ok: false, equivalent: false, error: `Could not parse expected answer: ${err.message}` };
    }

    // Unwrap `x = 4` vs `4` or `y = 2x + 2` vs `2*(x+1)`
    if (uAst.type === 'Equation' && eAst.type !== 'Equation') {
      const uw = unwrapAssignmentEq(uAst);
      if (uw.varName) {
        uAst = uw.expr;
      } else {
        // e.g. user wrote `2x = 8` and expected is `4` -> solve user equation
        const free = [...collectFreeVars(uAst, scope)];
        if (free.length === 1) {
          const solved = solveEquationAst(uAst, free[0], scope);
          const eVal = evalNumericSilent(eAst, scope);
          const eq = valuesEquivalent(solved, eVal, tol, absTol);
          return { ok: true, equivalent: eq, mode: 'equation', userValue: solved.roots, expectedValue: eVal };
        }
      }
    } else if (eAst.type === 'Equation' && uAst.type !== 'Equation') {
      const ew = unwrapAssignmentEq(eAst);
      if (ew.varName) {
        eAst = ew.expr;
      } else {
        const free = [...collectFreeVars(eAst, scope)];
        if (free.length === 1) {
          const solved = solveEquationAst(eAst, free[0], scope);
          const uVal = evalNumericSilent(uAst, scope);
          const eq = valuesEquivalent(uVal, solved, tol, absTol);
          return { ok: true, equivalent: eq, mode: 'equation', userValue: uVal, expectedValue: solved.roots };
        }
      }
    } else if (uAst.type === 'Equation' && eAst.type === 'Equation') {
      const uw = unwrapAssignmentEq(uAst);
      const ew = unwrapAssignmentEq(eAst);
      if (uw.varName && ew.varName && uw.varName === ew.varName) {
        uAst = uw.expr;
        eAst = ew.expr;
      } else {
        const uFree = [...collectFreeVars(uAst, scope)];
        const eFree = [...collectFreeVars(eAst, scope)];
        if (uFree.length === 1 && eFree.length === 1 && uFree[0] === eFree[0]) {
          const uSol = solveEquationAst(uAst, uFree[0], scope);
          const eSol = solveEquationAst(eAst, eFree[0], scope);
          const eq = valuesEquivalent(uSol, eSol, tol, absTol);
          return { ok: true, equivalent: eq, mode: 'equation', userValue: uSol.roots, expectedValue: eSol.roots };
        }
      }
    }

    const freeVars = new Set([...collectFreeVars(uAst, scope), ...collectFreeVars(eAst, scope)]);

    // Case 1: Pure numeric / matrix / vector / symbolic-command result
    if (freeVars.size === 0) {
      try {
        let uVal = evalAst(uAst, scope, 0);
        let eVal = evalAst(eAst, scope, 0);
        if (isSymbolic(uVal) || isSymbolic(eVal)) {
          uAst = isSymbolic(uVal) ? uVal.ast : uAst;
          eAst = isSymbolic(eVal) ? eVal.ast : eAst;
          // Fall through to symbolic check below
        } else {
          let eq = valuesEquivalent(uVal, eVal, tol, absTol);
          if (!eq && opts.allowPercentScale && typeof uVal === 'number' && typeof eVal === 'number') {
            eq = closeEnough(uVal * 100, eVal, tol, absTol);
          }
          const diff = typeof uVal === 'number' && typeof eVal === 'number' ? Math.abs(uVal - eVal) : null;
          return {
            ok: true,
            equivalent: eq,
            mode: isMatrix(uVal) || isVector(uVal) ? 'matrix' : 'numeric',
            userValue: isSolutions(uVal) ? uVal.roots : uVal,
            expectedValue: isSolutions(eVal) ? eVal.roots : eVal,
            diff,
          };
        }
      } catch (err) {
        return { ok: false, equivalent: false, error: err.message };
      }
    }

    // Case 2: Symbolic equivalence (simplify + 7-point multi-sample numerical verification)
    const simpU = simplifyAst(uAst);
    const simpE = simplifyAst(eAst);
    if (astEquals(simpU, simpE)) {
      return {
        ok: true,
        equivalent: true,
        exact: true,
        mode: 'symbolic',
        userValue: astToString(simpU),
        expectedValue: astToString(simpE),
      };
    }

    const varsList = [...collectFreeVars(simpU, scope), ...collectFreeVars(simpE, scope)]
      .filter((v, idx, arr) => arr.indexOf(v) === idx);

    // 7 primary safe sample points (mix of pos/neg/fractional) + positive backup points for log/sqrt domains
    const primarySamples = [0.37, 0.83, 1.41, 2.19, 3.07, -0.61, -1.73];
    const positiveBackups = [0.19, 0.53, 1.13, 1.79, 2.51, 3.47, 4.31, 5.23, 6.17];
    const varOffsets = [0, 0.29, 0.71, 1.17, 1.63, 2.09];

    let validMatches = 0;
    let totalChecked = 0;
    const samplePool = [...primarySamples, ...positiveBackups];

    for (let s = 0; s < samplePool.length && totalChecked < 7; s++) {
      const localVars = Object.assign(Object.create(null), scope.vars);
      const basePt = samplePool[s];
      for (let vi = 0; vi < varsList.length; vi++) {
        const off = varOffsets[vi % varOffsets.length];
        // Keep positive backups strictly positive for all variables
        localVars[varsList[vi]] = s >= primarySamples.length ? Math.abs(basePt) + off : basePt + off;
      }
      const localScope = { vars: localVars, fns: scope.fns };
      const uNum = evalNumericSilent(simpU, localScope);
      const eNum = evalNumericSilent(simpE, localScope);
      if (Number.isNaN(uNum) || Number.isNaN(eNum)) {
        // Outside real domain of one or both expressions (e.g. ln(x) for x < 0) — sample next point
        continue;
      }
      totalChecked++;
      if (!Number.isFinite(uNum) || !Number.isFinite(eNum)) {
        return {
          ok: true,
          equivalent: false,
          mode: 'symbolic',
          userValue: astToString(simpU),
          expectedValue: astToString(simpE),
        };
      }
      if (!closeEnough(uNum, eNum, tol, absTol)) {
        return {
          ok: true,
          equivalent: false,
          mode: 'symbolic',
          userValue: astToString(simpU),
          expectedValue: astToString(simpE),
        };
      }
      validMatches++;
    }

    const equivalent = totalChecked >= 5 && validMatches === totalChecked;
    return {
      ok: true,
      equivalent,
      mode: 'symbolic',
      samplesChecked: totalChecked,
      userValue: astToString(simpU),
      expectedValue: astToString(simpE),
    };
  }

  return {
    createScope,
    tokenize,
    parse: parseExpression,
    simplify: (input, scope) => {
      const ast = typeof input === 'string' ? parseExpression(input, ensureScope(scope)) : input;
      return makeSymbolic(expandUserFunctions(ast, ensureScope(scope)));
    },
    diff: (input, varName = 'x', scope) => {
      const sc = ensureScope(scope);
      const ast = typeof input === 'string' ? parseExpression(input, sc) : input;
      return makeSymbolic(differentiateAst(expandUserFunctions(ast, sc), varName));
    },
    toLatex,
    astToString,
    formatValue,
    valueToLatex,
    evaluateLine,
    evaluateNotebook,
    checkEquivalent,
  };
});
