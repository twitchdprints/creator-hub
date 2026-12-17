/* Appearance is local to this browser; no workspace data is written. */
window.UnboundTheme = (() => {
  'use strict';
  const key = 'unbound.appearance';
  const valid = value => ['light', 'dim', 'dark', 'system'].includes(value);
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'system';
  try { const stored = localStorage.getItem(key); if (valid(stored)) preference = stored; } catch (_) {}
  const effective = () => preference === 'system' ? (media.matches ? 'dark' : 'light') : preference;
  function apply() {
    const theme = effective();
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = ({light:'#E8E6EC',dim:'#393840',dark:'#202126'})[theme];
    const icon = document.querySelector('link[rel="icon"]');
    if (icon) icon.setAttribute('href', theme === 'light' ? '/favicon-light.svg' : '/favicon.svg');
    const select = document.getElementById('unbound-appearance');
    if (select) select.value = preference;
  }
  function set(value) {
    if (!valid(value)) return;
    preference = value;
    let persisted = true;
    try { localStorage.setItem(key, value); } catch (_) { persisted = false; }
    apply();
    const status = document.getElementById('unbound-appearance-status');
    if (status) status.textContent = persisted ? 'Appearance saved on this browser.' : 'Appearance applied for this session; browser storage is unavailable.';
  }
  function settingsPanel() {
    return `<section class="panel appearance-panel"><div class="panel-head"><h2>Appearance</h2></div><div class="form-field"><label for="unbound-appearance">Color theme</label><select id="unbound-appearance" aria-describedby="unbound-appearance-help"><option value="system" ${preference === 'system' ? 'selected' : ''}>System default</option><option value="light" ${preference === 'light' ? 'selected' : ''}>Light</option><option value="dim" ${preference === 'dim' ? 'selected' : ''}>Dim</option><option value="dark" ${preference === 'dark' ? 'selected' : ''}>Dark</option></select></div><p id="unbound-appearance-help">Choose your preferred appearance or follow your device. This setting is saved in this browser.</p><p id="unbound-appearance-status" role="status"></p></section>`;
  }
  document.addEventListener('change', e => { if (e.target.id === 'unbound-appearance') set(e.target.value); });
  if (media.addEventListener) media.addEventListener('change', () => { if (preference === 'system') apply(); });
  else if (media.addListener) media.addListener(() => { if (preference === 'system') apply(); });
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) { preference = valid(e.newValue) ? e.newValue : 'system'; apply(); } });
  apply();
  return {settingsPanel};
})();
