/* ═══════════════════════════════════════════════════
   notification.js  —  Toast Notification System
   ═══════════════════════════════════════════════════ */

const Toast = {
  _wrap: null,

  init() {
    if (!this._wrap) {
      this._wrap = document.getElementById('toast-wrap');
      if (!this._wrap) {
        this._wrap = document.createElement('div');
        this._wrap.id = 'toast-wrap';
        document.body.appendChild(this._wrap);
      }
    }
  },

  // type: 'info' | 'success' | 'error' | 'warning' | 'message' | 'request'
  show(type = 'info', title, msg, duration = 4500) {
    this.init();
    const icons = {
      info:    'ℹ️',
      success: '✅',
      error:   '❌',
      warning: '⚠️',
      message: '💬',
      request: '👤',
    };
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `
      <span class="toast-ico">${icons[type] || 'ℹ️'}</span>
      <div class="toast-body">
        <div class="toast-title">${title}</div>
        ${msg ? `<div class="toast-msg">${msg}</div>` : ''}
      </div>
      <button class="toast-close" onclick="this.closest('.toast').remove()">×</button>`;
    this._wrap.appendChild(t);
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 300);
    }, duration);
  },

  success(title, msg) { this.show('success', title, msg); },
  error(title, msg)   { this.show('error',   title, msg); },
  info(title, msg)    { this.show('info',    title, msg); },
  warning(title, msg) { this.show('warning', title, msg); },
  message(title, msg) { this.show('message', title, msg); },
};