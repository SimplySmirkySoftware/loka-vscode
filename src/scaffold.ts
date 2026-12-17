/**
 * Cost: one eligible header. Scan logical lines, then track namespace depth in the remaining tokens.
 * Skip directives and literal #if 0 branches. Scan both branches of other conditionals
 * without expanding macros or evaluating build flags.
 */
export function qualifiedPreviewName(text: string, stem: string): string | undefined {
  // Splicing happens before comments and directives. Mask literals so a quoted # is never a directive.
  const source = text.replace(/\\\r?\n/g, '').replace(
    /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g,
    token => token.startsWith('/') ? ' ' : '@');
  const tokens: string[] = [];
  let inactiveDepth = 0;
  for (const line of source.split('\n')) {
    const directive = /^\s*#\s*(\w*)\s*(.*)$/.exec(line.trimEnd());
    if (directive) {
      const [, keyword, argument] = directive;
      if (keyword === 'if' || keyword === 'ifdef' || keyword === 'ifndef') {
        if (inactiveDepth || (keyword === 'if' && argument === '0')) ++inactiveDepth;
      } else if (keyword === 'endif' && inactiveDepth) {
        --inactiveDepth;
      } else if (inactiveDepth <= 1 && (keyword === 'else' || keyword === 'elif')) {
        inactiveDepth = Number(keyword === 'elif' && argument === '0');
      }
    } else if (!inactiveDepth) {
      for (const token of line.match(/[A-Za-z_]\w*|::|[^\s]/g) ?? []) tokens.push(token);
    }
  }
  const namespaces: string[] = [];
  let depth = 0;
  let templateDeclaration = false;
  for (let i = 0; i < tokens.length; ++i) {
    const token = tokens[i];
    if (token === '}') {
      if (depth === namespaces.length) namespaces.pop();
      --depth;
      if (depth === namespaces.length) templateDeclaration = false;
    } else if (token === '{') {
      ++depth;
    } else if (depth === namespaces.length && (token === 'template' || token === ';')) {
      templateDeclaration = token === 'template';
    } else if (depth === namespaces.length && templateDeclaration && token === 'requires' &&
        ['requires', '&', '|', '(', '!', '='].includes(tokens[i - 1])) {
      // A requires-expression can end in a brace immediately before the class declaration.
      let j = i + 1;
      for (const [open, close] of [['(', ')'], ['{', '}']]) {
        if (tokens[j] !== open) continue;
        let nesting = 0;
        do {
          if (tokens[j] === open) ++nesting;
          if (tokens[j++] === close) --nesting;
        } while (nesting && j < tokens.length);
      }
      i = j - 1;
    } else if (depth === namespaces.length && token === 'namespace') {
      let j = i + 1;
      const names: string[] = [];
      while (/^[A-Za-z_]\w*$/.test(tokens[j] ?? '')) {
        names.push(tokens[j++]);
        if (tokens[j] !== '::') break;
        ++j;
      }
      if (tokens[j] === '{') {
        namespaces.push(names.join('::'));
        ++depth;
        i = j;
      }
    } else if (depth === namespaces.length && (token === 'class' || token === 'struct') &&
        !templateDeclaration && tokens[i - 1] !== '>' && tokens[i - 1] !== 'enum' && tokens[i + 1] === stem) {
      const next = tokens[i + 2] === 'final' ? i + 3 : i + 2;
      if (tokens[next] === '{' || tokens[next] === ':') return [...namespaces.filter(Boolean), stem].join('::');
    }
  }
}
