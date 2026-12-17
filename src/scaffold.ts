/** Cost: one eligible header; tokenize once and track named namespaces by brace depth. */
export function qualifiedPreviewName(text: string, stem: string): string | undefined {
  // Consume literals and comments as whole tokens so their braces and declarations disappear.
  const tokens = text.match(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[A-Za-z_]\w*|::|[^\s]/g)
    ?.filter(token => !/^\/[/*]|^["']/.test(token)) ?? [];
  const namespaces: string[] = [];
  let depth = 0;
  for (let i = 0; i < tokens.length; ++i) {
    const token = tokens[i];
    if (token === '}') {
      if (depth === namespaces.length) namespaces.pop();
      --depth;
    } else if (token === '{') {
      ++depth;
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
        tokens[i - 1] !== 'enum' && tokens[i + 1] === stem) {
      const next = tokens[i + 2] === 'final' ? i + 3 : i + 2;
      if (tokens[next] === '{' || tokens[next] === ':') return [...namespaces.filter(Boolean), stem].join('::');
    }
  }
}
