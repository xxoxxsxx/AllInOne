import MarkdownIt from 'markdown-it';

function resolveFile(target: string, current: string, files: string[]) {
  const parts = target.startsWith('/') ? [] : current.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  const relative = parts.join('/');
  if (files.includes(relative)) return relative;
  if (files.includes(target)) return target;
  const matches = files.filter(file => file.endsWith('/' + target));
  return matches.length === 1 ? matches[0] : null;
}

function decode(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}

export function renderNote(text: string, file: string, files: string[], pictures: string[], vault: string) {
  const prefix = vault ? `vault=${encodeURIComponent(vault)}&` : '';
  const md = new MarkdownIt({ html: false, breaks: true });
  const escape = md.utils.escapeHtml;
  const noteLink = (target: string) => {
    const [name, heading] = target.split('#');
    const dest = name ? resolveFile(/\.md$/i.test(name) ? name : name + '.md', file, files) : file;
    return dest ? `/notes?${prefix}file=${encodeURIComponent(dest)}${heading ? '#' + encodeURIComponent(heading) : ''}` : '';
  };
  const picture = (target: string, alt: string) => {
    const dest = resolveFile(target, file, pictures);
    if (!dest) return `<span class="note-missing">[图片未载入 · ${escape(alt || target)}]</span>`;
    const width = /^\d{1,4}$/.test(alt) ? ` width="${alt}"` : '';
    return `<img loading="lazy" src="/api/notes?${prefix}image=${encodeURIComponent(dest)}" alt="${escape(alt || target)}"${width}>`;
  };
  // 在行内解析阶段识别双链，避开围栏代码和行内代码。
  md.inline.ruler.before('link', 'wiki', (state, silent) => {
    const embed = state.src.startsWith('![[', state.pos);
    if (!embed && !state.src.startsWith('[[', state.pos)) return false;
    const start = state.pos + (embed ? 3 : 2);
    const end = state.src.indexOf(']]', start);
    if (end < 0 || end >= state.posMax) return false;
    const [target, label = ''] = state.src.slice(start, end).split('|');
    if (!target || target.includes('\n')) return false;
    if (!silent) {
      const token = state.push('wiki', '', 0);
      token.meta = { embed, target: target.trim(), label };
    }
    state.pos = end + 2;
    return true;
  });
  md.renderer.rules.wiki = (tokens, i) => {
    const { target, embed, label } = tokens[i].meta as { target: string; embed: boolean; label: string };
    if (embed) return picture(target, label);
    const url = noteLink(target);
    const title = escape(label || target);
    return url ? `<a href="${url}">${title}</a>` : `<span class="note-missing" title="未找到唯一匹配的笔记">${title}</span>`;
  };
  md.renderer.rules.image = (tokens, i) => picture(decode(String(tokens[i].attrGet('src') || '')), tokens[i].content);
  md.renderer.rules.link_open = (tokens, i, options, env, renderer) => {
    const token = tokens[i];
    const href = String(token.attrGet('href') || '');
    if (/^(https?:\/\/|mailto:)/i.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    } else {
      const url = noteLink(decode(href));
      if (!url) return '<a class="note-missing">';
      token.attrSet('href', url);
    }
    return renderer.renderToken(tokens, i, options);
  };
  md.renderer.rules.heading_open = (tokens, i, options, env, renderer) => {
    tokens[i].attrSet('id', 'note-' + tokens[i + 1].content);
    return renderer.renderToken(tokens, i, options);
  };
  return md.render(text);
}
