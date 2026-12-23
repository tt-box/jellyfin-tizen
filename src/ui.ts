// What several parts show the same way

// A value the TV or the server does not give
const NOT_AVAILABLE = '—';

// A short message over the page (a manual popover: top layer, not closed by the keys), read by the
// screen reader (role status), faded in and out
const TOAST_DURATION = 4000;
const TOAST_FADE = 300;
const TOAST_STYLE = '.tizenToast{inset:auto auto 8% 50%;translate:-50% 0;margin:0;padding:.6em 1.2em;border:0;border-radius:.3em;'
    + 'background:rgba(0,0,0,.8);color:#fff;font-size:1.3em;opacity:0;transition-property:opacity,display,overlay;transition-duration:.3s;transition-behavior:allow-discrete}'
    + '.tizenToast:popover-open{opacity:1}@starting-style{.tizenToast:popover-open{opacity:0}}';

function showToast(message: string): void {
    const toast = document.createElement('div');
    toast.className = 'tizenToast';
    toast.setAttribute('popover', 'manual');
    toast.setAttribute('role', 'status');
    const style = document.createElement('style');
    style.textContent = TOAST_STYLE;
    toast.append(style, message);
    document.body.append(toast);
    toast.showPopover();
    setTimeout(() => {
        toast.hidePopover();
        setTimeout(() => toast.remove(), TOAST_FADE);
    }, TOAST_DURATION);
}
