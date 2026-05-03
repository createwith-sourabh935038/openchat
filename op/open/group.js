/* ═══════════════════════════════════════════════════
   group.js  —  Group Chat Management
   ═══════════════════════════════════════════════════ */

const GroupManager = {
  pendingMembers: [],
  pendingImage: null,
  _session: null,

  // ── Open Create Group Modal ───────────────────────
  openModal(session) {
    this.pendingMembers = [];
    this.pendingImage   = null;
    this._session       = session;
    const m = document.getElementById('groupModal');
    if (!m) return;
    document.getElementById('gName').value = '';
    document.getElementById('gDesc').value = '';
    document.getElementById('gMemberSearch').value = '';
    this.renderChips();
    document.getElementById('gImgPreview').style.display = 'none';
    document.getElementById('gImgPlaceholder').style.display = '';
    this.renderFriendList(session, '');
    m.classList.remove('hidden');
  },

  closeModal() {
    const m = document.getElementById('groupModal');
    if (m) m.classList.add('hidden');
  },

  // ── Render all friends (filterable) ──────────────
  renderFriendList(session, query) {
    const container = document.getElementById('gMemberResults');
    const friends   = DB.getFriends(session.uid);
    const allFriends = friends
      .map(uid => DB.getUserByUid(uid))
      .filter(u => u && (!query || u.username.toLowerCase().includes(query.toLowerCase())));

    if (allFriends.length === 0) {
      const msg = query
        ? `No friends match "<strong>${Util.esc(query)}</strong>"`
        : 'No friends yet — add friends first!';
      container.innerHTML = `<div class="suggest-empty" style="padding:20px;text-align:center">${msg}</div>`;
      return;
    }

    container.innerHTML = allFriends.map(u => {
      const already = this.pendingMembers.find(m => m.uid === u.uid);
      const bgRow   = already ? '#eff6ff' : 'transparent';
      const bgHover = already ? '#dbeafe' : 'var(--bg-hover)';
      const checkEl = already
        ? `<div style="width:22px;height:22px;border-radius:50%;background:var(--blue);display:flex;align-items:center;justify-content:center;color:#fff;font-size:.85rem;font-weight:700">✓</div>`
        : `<div style="width:22px;height:22px;border-radius:50%;border:2px solid var(--border);display:flex;align-items:center;justify-content:center;color:var(--text-3);font-size:1rem">+</div>`;

      return `<div
          onclick="GroupManager.toggleMember('${u.uid}','${u.username.replace(/\\/g,'\\\\').replace(/'/g,"\\'")}')"
          style="display:flex;align-items:center;gap:11px;padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border-2);background:${bgRow};transition:background .15s"
          onmouseover="this.style.background='${bgHover}'"
          onmouseout="this.style.background='${bgRow}'">
          <div class="av av-sm relative" style="background:${Util.userColor(u.uid)};flex-shrink:0">
            ${u.username[0].toUpperCase()}
            <span class="av-status ${u.online ? 'online' : ''}"></span>
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-family:var(--font-d);font-size:.875rem;font-weight:700;color:var(--text-1)">${Util.esc(u.username)}</div>
            <div style="font-size:.72rem;color:var(--text-2)">${u.online ? '🟢 Online' : '⚫ Offline'}</div>
          </div>
          <div style="flex-shrink:0">${checkEl}</div>
        </div>`;
    }).join('');
  },

  // ── Search filter ─────────────────────────────────
  searchMembers(query, session) {
    this.renderFriendList(session, query);
  },

  toggleMember(uid, username) {
    const idx = this.pendingMembers.findIndex(m => m.uid === uid);
    if (idx >= 0) this.pendingMembers.splice(idx, 1);
    else this.pendingMembers.push({ uid, username });
    this.renderChips();
    // Re-render list to update checkmarks
    if (this._session) this.renderFriendList(this._session, document.getElementById('gMemberSearch')?.value || '');
  },

  removeMember(uid) {
    this.pendingMembers = this.pendingMembers.filter(m => m.uid !== uid);
    this.renderChips();
    if (this._session) this.renderFriendList(this._session, document.getElementById('gMemberSearch')?.value || '');
  },

  renderChips() {
    const wrap = document.getElementById('gMemberChips');
    if (!wrap) return;
    if (this.pendingMembers.length === 0) {
      wrap.innerHTML = `<span style="font-size:.78rem;color:var(--text-3);font-style:italic">No members selected yet — tap a friend below</span>`;
      return;
    }
    wrap.innerHTML = this.pendingMembers.map(m => `
      <span class="chip">
        ${Util.esc(m.username)}
        <button class="chip-rm" onclick="GroupManager.removeMember('${m.uid}')">×</button>
      </span>`).join('');
  },

  // ── Image upload ──────────────────────────────────
  handleImageUpload(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      this.pendingImage = e.target.result;
      const prev = document.getElementById('gImgPreview');
      const plh  = document.getElementById('gImgPlaceholder');
      prev.src = this.pendingImage;
      prev.style.display = 'block';
      plh.style.display  = 'none';
    };
    reader.readAsDataURL(file);
  },

  // ── Create ────────────────────────────────────────
  create(session) {
    const name = document.getElementById('gName').value.trim();
    const desc = document.getElementById('gDesc').value.trim();

    if (!name)                            { Toast.error('Missing Name', 'Please enter a group name.'); return; }
    if (this.pendingMembers.length === 0) { Toast.error('No Members',  'Select at least one friend.'); return; }

    const members = [session.uid, ...this.pendingMembers.map(m => m.uid)];
    const group   = DB.createGroup({
      name, description: desc,
      members, createdBy: session.uid,
      image: this.pendingImage,
    });

    this.closeModal();
    Toast.success('Group created! 🎉', `"${name}" is ready`);
    return group;
  },
};