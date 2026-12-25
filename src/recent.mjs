// Finished threads on the home screen: folded away until asked for.
export const RECENT_CSS = String.raw`
.recent-unread { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--blue); }
.recent-day { padding: 14px 16px 2px 62px; font-size: 12px; font-weight: 500; color: var(--text-2); }
.row.recent-row { align-items: flex-start; min-height: 44px; padding: 9px 16px 9px 10px; }
.recent-row .unread-dot { margin-top: 7px; }
.recent-row .logo-wrap { height: 20px; }
.recent-row .logo-wrap img { width: 17px; height: 17px; opacity: 0.6; }
.recent-row.unread .logo-wrap img { opacity: 1; }
.recent-title { flex: 1; min-width: 0; display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; font-size: 14.5px; font-weight: 400; line-height: 1.38; letter-spacing: -0.01em; color: #c8c8ce; }
.recent-row.unread .recent-title { font-weight: 600; color: #fff; }
.recent-time { flex: none; margin-left: 6px; font-size: 12px; line-height: 20px; font-variant-numeric: tabular-nums; color: var(--text-2); }
`;

export const RECENT_JS = String.raw`
const RECENT_ICON = '<span class="tb-status-icon" style="color:var(--text-3)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.8"/><polyline points="8 4.8 8 8.2 10.3 9.6"/></svg></span>';

function recentDay(ms) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  const days = Math.round((midnight - day) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(day);
  return 'Earlier';
}

function recentTime(ms, day) {
  if (day === 'Today') return ago(ms);
  if (day === 'Earlier') return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(ms);
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(ms);
}

function recentRowHtml(s, day) {
  const key = s.issueKey || (String(s.title).match(/^[A-Z]{2,6}-\d+/) || [''])[0];
  return '<button type="button" class="row recent-row' + (isThreadUnread(s) ? ' unread' : '') + '" data-key="' + esc(s.provider + ':' + s.id) + '" data-idx="' + threads.indexOf(s) + '" data-child="-1">' +
    '<i class="unread-dot"></i>' + logoHtml(s.provider, false) +
    '<span class="recent-title">' + esc(s.issue?.title || stripIssuePrefix(s.title, key)) + '</span>' +
    '<span class="recent-time">' + esc(recentTime(s.updatedAtMs, day)) + '</span></button>';
}

function recentSectionHtml(list) {
  if (!list.length) return '';
  const sorted = [...list].sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
  let day = 'Today';
  const rows = sorted.map((s) => {
    const next = recentDay(s.updatedAtMs);
    const label = next === day ? '' : '<div class="recent-day" data-key="day:' + next + '">' + next + '</div>';
    day = next;
    return label + recentRowHtml(s, next);
  });
  const open = recentOpen || filter === 'hidden';
  return '<section class="tb-section recent' + (open ? '' : ' collapsed') + '">' +
    '<button type="button" class="tb-sec-head" data-key="lane:recent" data-lane-toggle="recent" aria-expanded="' + open + '">' + RECENT_ICON +
    '<span class="tb-sec-title">Recent</span>' + (list.some((s) => isThreadUnread(s)) ? '<i class="recent-unread" role="img" aria-label="Unread"></i>' : '') +
    '<span class="tb-sec-count">' + list.length + '</span><svg class="tb-sec-chev" viewBox="0 0 16 16"><polyline points="4 6 8 10 12 6"/></svg></button>' +
    '<div class="tb-sec-body"' + (open ? '' : ' inert') + '><div class="tb-sec-clip">' + rows.join('') + '</div></div></section>';
}
`;
