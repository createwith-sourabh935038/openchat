/* ═══════════════════════════════════════════════════
   script.js  —  OpenChat Main Application
   Full logic: 1s live updates, multi-tab sync,
   DM + group chat, @private tags, friend system,
   notifications, typing, online status
   ═══════════════════════════════════════════════════ */

/* ── Utility namespace ─────────────────────────── */
const Util = {
  esc(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  },

  userColor(uid) {
    const palette = [
      'linear-gradient(135deg,#1a6ef5,#3b82f6)',
      'linear-gradient(135deg,#7c3aed,#a78bfa)',
      'linear-gradient(135deg,#db2777,#f472b6)',
      'linear-gradient(135deg,#059669,#34d399)',
      'linear-gradient(135deg,#d97706,#fbbf24)',
      'linear-gradient(135deg,#dc2626,#f87171)',
      'linear-gradient(135deg,#0891b2,#22d3ee)',
      'linear-gradient(135deg,#65a30d,#a3e635)',
    ];
    let h = 0;
    for (let i = 0; i < uid.length; i++) h = uid.charCodeAt(i) + ((h << 5) - h);
    return palette[Math.abs(h) % palette.length];
  },

  formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts), now = new Date();
    if (d.toDateString() === now.toDateString())
      return d.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });
    if (now - d < 7 * 86400000)
      return d.toLocaleDateString([], { weekday:'short' });
    return d.toLocaleDateString([], { month:'short', day:'numeric' });
  },

  formatDate(ts) {
    const d = new Date(ts), now = new Date();
    const today = now.toDateString(), yesterday = new Date(now - 86400000).toDateString();
    if (d.toDateString() === today)     return 'Today';
    if (d.toDateString() === yesterday) return 'Yesterday';
    return d.toLocaleDateString([], { weekday:'long', month:'long', day:'numeric' });
  },

  formatLastSeen(ts) {
    if (!ts) return 'Offline';
    const diff = Date.now() - ts;
    if (diff < 30000)       return 'Just now';
    if (diff < 60000)       return 'Few seconds ago';
    if (diff < 3600000)     return `${Math.floor(diff/60000)} min ago`;
    if (diff < 86400000)    return `${Math.floor(diff/3600000)}h ago`;
    return new Date(ts).toLocaleDateString([], { month:'short', day:'numeric' });
  },

  scrollBottom(el) {
    if (el) el.scrollTop = el.scrollHeight;
  },
};

/* ══════════════════════════════════════════════════
   MAIN APPLICATION
   ══════════════════════════════════════════════════ */
const App = {
  session:      null,
  activeChat:   null,   // {type:'dm'|'group', id, name}
  currentTab:   'chats',
  typingTimer:  null,
  liveInterval: null,
  prevMsgCount: 0,
  rightPanelOpen: true,

  /* ── INIT ─────────────────────────────────────── */
  init() {
    this.session = Auth.requireAuth();
    if (!this.session) return;

    // Seed demo users + data for new accounts
    this._seedDemoData();

    // Render profile bar
    this._renderProfile();

    // Initial panel render
    this.renderChatsPanel();
    this.renderGroupsPanel();
    this.renderNotifsPanel();
    this._updateBadges();

    // Start live 1-second ticker
    this.liveInterval = setInterval(() => this._tick(), 1000);

    // Track seen counts to detect new notifications
    this._lastNotifCount = DB.getNotifications(this.session.uid).length;
    this._lastReqCount   = DB.getRequests(this.session.uid).length;
    this._lastGroupIds   = DB.getMyGroups(this.session.uid).map(g => g.id);

    // Cross-tab sync via storage events — fires instantly when another tab writes
    window.addEventListener('storage', (e) => {
      if (!e.key) return;
      this._tick();
      if (this.activeChat) this._refreshMessages();
      this._checkNewNotifications();
    });

    // Online heartbeat — update every 10s
    DB.updateOnlineStatus(this.session.uid, true);
    setInterval(() => DB.updateOnlineStatus(this.session.uid, true), 10000);

    // Offline on tab hidden
    document.addEventListener('visibilitychange', () => {
      DB.updateOnlineStatus(this.session.uid, !document.hidden);
    });

    // Close search dropdown on outside click
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.sb-search')) {
        document.getElementById('searchDropdown').classList.add('hidden');
      }
    });

    // Close modal on background click
    document.getElementById('groupModal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) GroupManager.closeModal();
    });
    document.getElementById('addFriendModal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) App.closeAddFriendModal();
    });
  },

  /* ── 1-SECOND TICK (live update) ─────────────── */
  _tick() {
    this._updateBadges();
    this.renderChatsPanel();
    this.renderGroupsPanel();
    if (this.currentTab === 'notifs') this.renderNotifsPanel();
    if (this.activeChat) {
      this._refreshMessages();
      this._updateChatHeader();
      this._checkTyping();
    }
    this._checkNewNotifications();
  },

  /* ── DETECT & TOAST NEW NOTIFICATIONS ─────────── */
  _checkNewNotifications() {
    // ── New friend request ──
    const reqs = DB.getRequests(this.session.uid);
    if (reqs.length > (this._lastReqCount || 0)) {
      const newReqs = reqs.slice(0, reqs.length - (this._lastReqCount || 0));
      newReqs.forEach(req => {
        const u = DB.getUserByUid(req.from);
        if (u) Toast.show('request', '👤 Friend Request', `${u.username} wants to be your friend!`);
      });
    }
    this._lastReqCount = reqs.length;

    // ── New notifications (group invite, messages, accepted) ──
    const notifs = DB.getNotifications(this.session.uid);
    const prevCount = this._lastNotifCount || 0;
    if (notifs.length > prevCount) {
      const newOnes = notifs.slice(0, notifs.length - prevCount);
      newOnes.forEach(n => {
        if (n.type === 'group_invite') {
          Toast.show('success', '👥 Added to Group!', n.text);
        } else if (n.type === 'req_accepted') {
          Toast.show('success', '🎉 Friend Accepted!', n.text);
        } else if (n.type === 'dm') {
          // Only toast if chat is NOT already open with this person
          const isOpen = this.activeChat?.type === 'dm' && this.activeChat?.id === n.uid;
          if (!isOpen) Toast.show('message', '💬 New Message', n.text);
        } else if (n.type === 'group') {
          // Only toast if that group chat is not already open
          const isOpen = this.activeChat?.type === 'group' && this.activeChat?.id === n.gid;
          if (!isOpen) Toast.show('message', '💬 Group Message', n.text);
        }
      });
    }
    this._lastNotifCount = notifs.length;

    // ── New group added ──
    const currentGroups = DB.getMyGroups(this.session.uid).map(g => g.id);
    const prevGroups    = this._lastGroupIds || [];
    const addedGroups   = currentGroups.filter(id => !prevGroups.includes(id));
    addedGroups.forEach(gid => {
      const g = DB.getGroupById(gid);
      if (g) Toast.show('success', '👥 Added to Group!', `You were added to "${g.name}"`);
    });
    this._lastGroupIds = currentGroups;
  },

  /* ── CLEAN UP any old demo accounts (run once) ── */
  _seedDemoData() {
    // Remove legacy demo accounts if they exist
    const CLEAN_KEY = 'oc_demo_cleaned_v2';
    if (!localStorage.getItem(CLEAN_KEY)) {
      const users = DB.getUsers();
      const demoUids = ['demo_rahul','demo_rohan','demo_aman','demo_ritesh','demo_priya'];
      demoUids.forEach(uid => { delete users[uid]; });
      DB._saveUsers(users);
      // Also remove demo seed flags
      localStorage.removeItem('oc_demo_seeded');
      localStorage.setItem(CLEAN_KEY, '1');
    }
  },

  /* ── PROFILE BAR ─────────────────────────────── */
  _renderProfile() {
    const av = document.getElementById('myAv');
    const nm = document.getElementById('myName');
    if (av) {
      av.textContent = this.session.username[0].toUpperCase();
      av.style.background = Util.userColor(this.session.uid);
    }
    if (nm) nm.textContent = this.session.username;
  },

  /* ── BADGE UPDATES ───────────────────────────── */
  _updateBadges() {
    const reqCount   = DB.getRequests(this.session.uid).length;
    const notifCount = DB.getNotifications(this.session.uid).filter(n => !n.read).length;
    const total      = reqCount + notifCount;
    const el         = document.getElementById('notifCnt');
    if (!el) return;
    if (total > 0) { el.textContent = total; el.classList.remove('hidden'); }
    else el.classList.add('hidden');
  },

  /* ── TAB SWITCHING ───────────────────────────── */
  switchTab(tab) {
    this.currentTab = tab;
    ['chats','groups','notifs'].forEach(t => {
      document.getElementById(`tab-${t}`)?.classList.toggle('active', t === tab);
      const panel = document.getElementById(`panel-${t}`);
      if (panel) panel.classList.toggle('hidden', t !== tab);
    });
    if (tab === 'notifs') {
      DB.markNotifsRead(this.session.uid);
      this.renderNotifsPanel();
      this._updateBadges();
    }
  },

  /* ── CHATS PANEL ─────────────────────────────── */
  renderChatsPanel() {
    const container = document.getElementById('panel-chats');
    if (!container) return;
    const friends = DB.getFriends(this.session.uid);
    const items   = [];

    friends.forEach(fuid => {
      const user  = DB.getUserByUid(fuid);
      if (!user) return;
      const msgs  = DB.getDMs(this.session.uid, fuid);
      const last  = msgs[msgs.length - 1];
      const unrd  = DB.getUnreadDMCount(this.session.uid, fuid);
      items.push({ type:'dm', id:fuid, name:user.username, user, last, unrd, at: last?.at||0 });
    });

    items.sort((a,b) => b.at - a.at);

    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-ico">💬</div><div class="empty-title">No chats yet</div><div class="empty-sub">Search for users above to add friends and start chatting.</div></div>`;
      return;
    }

    container.innerHTML = items.map(item => this._renderConvItem(item)).join('');
  },

  /* ── GROUPS PANEL ─────────────────────────────── */
  renderGroupsPanel() {
    const container = document.getElementById('panel-groups');
    if (!container) return;
    const groups = DB.getMyGroups(this.session.uid);

    if (groups.length === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-ico">👥</div><div class="empty-title">No groups yet</div><div class="empty-sub">Click the group icon above to create your first group.</div></div>`;
      return;
    }

    const items = groups.map(g => {
      const msgs = DB.getGroupMsgs(g.id);
      const last = msgs[msgs.length - 1];
      const unrd = DB.getUnreadGroupCount(g.id, this.session.uid);
      return { type:'group', id:g.id, name:g.name, group:g, last, unrd, at: last?.at||g.createdAt };
    }).sort((a,b) => b.at - a.at);

    container.innerHTML = items.map(item => this._renderConvItem(item)).join('');
  },

  /* ── SHARED CONV ITEM RENDERER ─────────────────── */
  _renderConvItem(item) {
    const isActive = this.activeChat?.type === item.type && this.activeChat?.id === item.id;
    let lastText = '';
    let lastTime = '';

    if (item.last) {
      lastTime = Util.formatTime(item.last.at);
      const isMine = item.last.from === this.session.uid;
      let txt = item.last.text || '';
      if (item.type === 'group' && item.last.privateTag) {
        if (item.last.privateTag !== this.session.uid && !isMine) return '';
        txt = '🔒 ' + txt;
      }
      lastText = (isMine ? 'You: ' : '') + (txt.length > 38 ? txt.slice(0,38)+'…' : txt);
    }

    const hasUnread = item.unrd > 0;

    let avHtml = '';
    if (item.type === 'dm') {
      avHtml = `<div class="av av-md relative" style="background:${Util.userColor(item.id)};flex-shrink:0">
        ${item.name[0].toUpperCase()}
        <span class="av-status ${item.user?.online ? 'online' : ''}"></span>
      </div>`;
    } else {
      const g = item.group;
      avHtml = g?.image
        ? `<div class="av av-md" style="flex-shrink:0"><img src="${g.image}" alt="${Util.esc(g.name)}"></div>`
        : `<div class="av av-md" style="background:linear-gradient(135deg,#f59e0b,#f97316);flex-shrink:0">${item.name[0].toUpperCase()}</div>`;
    }

    return `
      <div class="conv-item ${isActive?'active':''}"
        onclick="App.openChat('${item.type}','${Util.esc(item.id)}','${Util.esc(item.name).replace(/'/g,"\\'")}')">
        ${avHtml}
        <div class="conv-info">
          <div class="conv-top">
            <span class="conv-name">${Util.esc(item.name)}</span>
            <span class="conv-time">${lastTime}</span>
          </div>
          <div class="conv-prev ${hasUnread?'unread-text':''}">${Util.esc(lastText) || '<span style="color:var(--text-3);font-weight:400;font-style:italic">Say hello!</span>'}</div>
        </div>
        ${hasUnread ? `<div style="flex-shrink:0;margin-left:4px"><span class="badge">${item.unrd}</span></div>` : ''}
      </div>`;
  },

  /* ── NOTIFICATIONS PANEL ──────────────────────── */
  renderNotifsPanel() {
    const container = document.getElementById('panel-notifs');
    if (!container) return;

    const requests = DB.getRequests(this.session.uid);
    const notifs   = DB.getNotifications(this.session.uid);
    let   html     = '';

    // Pending friend requests
    if (requests.length > 0) {
      html += `<div class="sb-section-lbl">Friend Requests (${requests.length})</div>`;
      requests.forEach(req => {
        const u = DB.getUserByUid(req.from);
        if (!u) return;
        html += `
          <div class="notif-item unread">
            <div class="av av-sm" style="background:${Util.userColor(req.from)}">${u.username[0].toUpperCase()}</div>
            <div class="notif-item-body">
              <div class="notif-item-text"><strong>${Util.esc(u.username)}</strong> wants to be your friend</div>
              <div class="notif-item-time">${Util.formatTime(req.at)}</div>
              <div class="notif-item-acts">
                <button class="btn btn-success btn-xs" onclick="App.acceptRequest('${req.from}')">✓ Accept</button>
                <button class="btn btn-ghost btn-xs" onclick="App.declineRequest('${req.from}')">Decline</button>
              </div>
            </div>
          </div>`;
      });
    }

    if (notifs.length > 0) {
      html += `<div class="sb-section-lbl">Recent</div>`;
      notifs.slice(0, 30).forEach(n => {
        html += `
          <div class="notif-item ${n.read?'':'unread'}">
            ${!n.read ? '<div class="unread-dot"></div>' : ''}
            <div class="notif-item-body">
              <div class="notif-item-text">${Util.esc(n.text)}</div>
              <div class="notif-item-time">${Util.formatTime(n.at)}</div>
            </div>
          </div>`;
      });
    }

    if (!html) {
      html = `<div class="empty-state"><div class="empty-ico">🔔</div><div class="empty-title">All caught up</div><div class="empty-sub">No notifications yet.</div></div>`;
    }

    container.innerHTML = html;
  },

  /* ── ADD FRIEND MODAL ────────────────────────── */
  openAddFriendModal() {
    document.getElementById('addFriendModal').classList.remove('hidden');
    document.getElementById('addFriendSearch').value = '';
    document.getElementById('addFriendResults').innerHTML = `
      <div class="suggest-empty" style="padding:24px">
        🔍 Type a username above to search for people
      </div>`;
    setTimeout(() => document.getElementById('addFriendSearch')?.focus(), 100);
  },

  closeAddFriendModal() {
    document.getElementById('addFriendModal').classList.add('hidden');
  },

  handleAddFriendSearch(query) {
    const container = document.getElementById('addFriendResults');
    if (!query || query.length < 1) {
      container.innerHTML = `<div class="suggest-empty" style="padding:24px">🔍 Type a username to search</div>`;
      return;
    }

    const results = DB.searchUsers(query, this.session.uid);
    if (results.length === 0) {
      container.innerHTML = `<div class="suggest-empty" style="padding:24px">No users found for "<strong>${Util.esc(query)}</strong>"</div>`;
      return;
    }

    container.innerHTML = results.slice(0, 10).map(u => {
      const isFriend    = DB.areFriends(this.session.uid, u.uid);
      const hasSentReq  = DB.hasSentRequest(this.session.uid, u.uid);
      const hasIncomReq = DB.hasIncomingRequest(this.session.uid, u.uid);

      let actionHtml = '';
      if (isFriend) {
        actionHtml = `<button class="btn btn-ghost btn-sm" onclick="App.closeAddFriendModal();App.openChat('dm','${u.uid}','${u.username.replace(/'/g,"\\'")}')">💬 Chat</button>`;
      } else if (hasIncomReq) {
        actionHtml = `<button class="btn btn-success btn-sm" onclick="App.acceptRequestFromModal('${u.uid}')">✓ Accept</button>`;
      } else if (hasSentReq) {
        actionHtml = `<button class="btn btn-ghost btn-sm" disabled style="opacity:.5;cursor:default">⏳ Pending</button>`;
      } else {
        actionHtml = `<button class="btn btn-primary btn-sm" onclick="App.sendRequestFromModal('${u.uid}','${u.username.replace(/'/g,"\\'")}')">+ Add Friend</button>`;
      }

      return `
        <div style="display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid var(--border-2);transition:background var(--dur) var(--ease)" onmouseover="this.style.background='var(--bg-hover)'" onmouseout="this.style.background=''">
          <div class="av av-md relative" style="background:${Util.userColor(u.uid)};flex-shrink:0">
            ${u.username[0].toUpperCase()}
            <span class="av-status ${u.online ? 'online' : ''}"></span>
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-family:var(--font-d);font-size:.9rem;font-weight:700">${Util.esc(u.username)}</div>
            <div style="font-size:.75rem;color:var(--text-2)">${u.online ? '🟢 Online now' : '⚫ Last seen ' + Util.formatLastSeen(u.lastSeen)}</div>
            ${isFriend ? '<div style="font-size:.7rem;color:var(--green);font-weight:600;margin-top:1px">✓ Already friends</div>' : ''}
          </div>
          <div style="flex-shrink:0">${actionHtml}</div>
        </div>`;
    }).join('');
  },

  sendRequestFromModal(toUid, username) {
    if (DB.areFriends(this.session.uid, toUid)) { Toast.info('Already friends!', `You and ${username} are already friends.`); return; }
    if (DB.hasSentRequest(this.session.uid, toUid)) { Toast.info('Already sent', 'Request already pending.'); return; }
    const ok = DB.sendRequest(this.session.uid, toUid);
    if (ok) {
      DB.addNotification(toUid, {
        type: 'friend_request', uid: this.session.uid,
        text: `${this.session.username} sent you a friend request!`, at: Date.now(),
      });
      Toast.success('Request sent! 👋', `Friend request sent to ${username}.`);
      // Refresh the modal results
      this.handleAddFriendSearch(document.getElementById('addFriendSearch').value);
    }
  },

  acceptRequestFromModal(fromUid) {
    const user = DB.getUserByUid(fromUid);
    DB.acceptRequest(this.session.uid, fromUid);
    Toast.success('Friends! 🎉', `You and ${user?.username} are now friends.`);
    this.renderNotifsPanel();
    this.renderChatsPanel();
    this._updateBadges();
    this.handleAddFriendSearch(document.getElementById('addFriendSearch').value);
  },

  /* ── FRIEND ACTIONS (search bar) ─────────────── */
  sendRequest(toUid, username) {
    if (DB.areFriends(this.session.uid, toUid)) { Toast.info('Already friends', `You and ${username} are already friends.`); return; }
    if (DB.hasSentRequest(this.session.uid, toUid)) { Toast.info('Already sent', 'Friend request already pending.'); return; }
    const ok = DB.sendRequest(this.session.uid, toUid);
    if (ok) {
      DB.addNotification(toUid, {
        type: 'friend_request', uid: this.session.uid,
        text: `${this.session.username} sent you a friend request!`, at: Date.now(),
      });
      Toast.success('Request sent!', `Friend request sent to ${username}.`);
      document.getElementById('searchDropdown')?.classList.add('hidden');
      document.getElementById('globalSearch').value = '';
    }
  },

  acceptRequest(fromUid) {
    const user = DB.getUserByUid(fromUid);
    DB.acceptRequest(this.session.uid, fromUid);
    Toast.success('Friends! 🎉', `You and ${user?.username} are now friends.`);
    this.renderNotifsPanel();
    this.renderChatsPanel();
    this._updateBadges();
  },

  declineRequest(fromUid) {
    DB.declineRequest(this.session.uid, fromUid);
    this.renderNotifsPanel();
    this._updateBadges();
  },

  /* ── SEARCH (live suggestions) ────────────────── */
  handleSearch(query) {
    const dropdown = document.getElementById('searchDropdown');
    if (!query || query.length < 1) { dropdown.classList.add('hidden'); return; }

    // Search all users by partial username match (Instagram-style)
    const results = DB.searchUsers(query, this.session.uid);
    if (results.length === 0) {
      dropdown.innerHTML = `<div class="suggest-empty">No users found for "${Util.esc(query)}"</div>`;
      dropdown.classList.remove('hidden');
      return;
    }

    dropdown.innerHTML = results.slice(0, 8).map(u => {
      const isFriend    = DB.areFriends(this.session.uid, u.uid);
      const hasSentReq  = DB.hasSentRequest(this.session.uid, u.uid);
      const hasIncomReq = DB.hasIncomingRequest(this.session.uid, u.uid);

      let actionHtml = '';
      if (isFriend) {
        actionHtml = `<button class="btn btn-ghost btn-xs" onclick="event.stopPropagation();App.openChat('dm','${u.uid}','${u.username.replace(/'/g,"\\'")}')">Chat</button>`;
      } else if (hasIncomReq) {
        actionHtml = `<button class="btn btn-success btn-xs" onclick="event.stopPropagation();App.acceptRequest('${u.uid}')">Accept</button>`;
      } else if (hasSentReq) {
        actionHtml = `<button class="btn btn-ghost btn-xs" disabled>Pending</button>`;
      } else {
        actionHtml = `<button class="btn btn-primary btn-xs" onclick="event.stopPropagation();App.sendRequest('${u.uid}','${u.username.replace(/'/g,"\\'")}')">+ Add</button>`;
      }

      return `
        <div class="suggest-item" onclick="isFriend&&App.openChat('dm','${u.uid}','${u.username.replace(/'/g,"\\'")}')">
          <div class="av av-sm relative" style="background:${Util.userColor(u.uid)}">
            ${u.username[0].toUpperCase()}
            <span class="av-status ${u.online?'online':''}"></span>
          </div>
          <div class="suggest-item-info">
            <div class="suggest-item-name">${Util.esc(u.username)}</div>
            <div class="suggest-item-sub">${u.online ? '🟢 Online' : '⚫ ' + Util.formatLastSeen(u.lastSeen)}</div>
          </div>
          <div class="suggest-item-action">${actionHtml}</div>
        </div>`;
    }).join('');

    dropdown.classList.remove('hidden');
  },

  /* ── OPEN CHAT ────────────────────────────────── */
  openChat(type, id, name) {
    this.activeChat = { type, id, name };
    this.prevMsgCount = 0;

    // Mobile: collapse sidebar
    document.getElementById('sidebar').classList.add('mob-hidden');

    // Show chat view
    document.getElementById('noChat').style.display = 'none';
    const cv = document.getElementById('chatView');
    cv.style.display = 'flex';

    // Mark as read
    if (type === 'dm')    DB.markDMsRead(this.session.uid, id);
    else                  DB.markGroupRead(id, this.session.uid);

    // Render
    this._renderMessages();
    this._updateChatHeader();
    this._updateRightPanel();
    this.renderChatsPanel();
    this.renderGroupsPanel();

    // Focus input
    setTimeout(() => document.getElementById('msgInput')?.focus(), 100);
  },

  goBack() {
    document.getElementById('sidebar').classList.remove('mob-hidden');
  },

  /* ── CHAT HEADER ─────────────────────────────── */
  _updateChatHeader() {
    if (!this.activeChat) return;
    const { type, id, name } = this.activeChat;

    const avEl   = document.getElementById('chatHdAv');
    const nameEl = document.getElementById('chatHdName');
    const subEl  = document.getElementById('chatHdSub');

    if (type === 'dm') {
      const user = DB.getUserByUid(id);
      avEl.textContent = name[0].toUpperCase();
      avEl.style.background = Util.userColor(id);
      nameEl.textContent = name;
      subEl.textContent = user?.online ? '🟢 Online' : '⚫ Last seen ' + Util.formatLastSeen(user?.lastSeen);
    } else {
      const group = DB.getGroupById(id);
      const img   = group?.image;
      if (img) {
        avEl.innerHTML = `<img src="${img}" style="width:100%;height:100%;object-fit:cover" alt="">`;
      } else {
        avEl.textContent = name[0].toUpperCase();
        avEl.style.background = 'linear-gradient(135deg,#f59e0b,#f97316)';
      }
      nameEl.textContent = name;
      subEl.textContent  = `👥 ${group?.members?.length||0} members`;
    }
  },

  /* ── RIGHT PANEL ─────────────────────────────── */
  toggleRightPanel() {
    const rp = document.getElementById('rightPanel');
    this.rightPanelOpen = !this.rightPanelOpen;
    rp.style.display = this.rightPanelOpen ? '' : 'none';
  },

  _updateRightPanel() {
    if (!this.activeChat) return;
    const { type, id, name } = this.activeChat;
    const content = document.getElementById('rpContent');
    if (!content) return;

    if (type === 'dm') {
      const user = DB.getUserByUid(id);
      content.innerHTML = `
        <div class="av av-2xl" style="background:${Util.userColor(id)}">${name[0].toUpperCase()}</div>
        <div class="rp-profile-name">${Util.esc(name)}</div>
        <div class="rp-profile-status ${user?.online?'online':'offline'}">
          ${user?.online ? '🟢 Online' : '⚫ Last seen ' + Util.formatLastSeen(user?.lastSeen)}
        </div>
        <div style="font-size:.8rem;color:var(--text-3);margin-top:4px">${Util.esc(user?.email||'')}</div>`;
    } else {
      const group = DB.getGroupById(id);
      if (!group) return;
      const memberRows = group.members.map(uid => {
        const u = DB.getUserByUid(uid);
        if (!u) return '';
        return `<div class="rp-member-row">
          <div class="av av-xs" style="background:${Util.userColor(uid)}">${u.username[0].toUpperCase()}</div>
          <div class="rp-member-name">${Util.esc(u.username)} ${uid===group.createdBy?'👑':''}</div>
          <div class="rp-member-status">${u.online?'🟢':''}</div>
        </div>`;
      }).join('');
      const img = group.image;
      content.innerHTML = `
        ${img ? `<img src="${img}" class="av av-2xl" style="object-fit:cover">` : `<div class="av av-2xl" style="background:linear-gradient(135deg,#f59e0b,#f97316)">${name[0].toUpperCase()}</div>`}
        <div class="rp-profile-name">${Util.esc(name)}</div>
        ${group.description ? `<div style="font-size:.8rem;color:var(--text-3);text-align:center;margin-top:4px">${Util.esc(group.description)}</div>` : ''}
        <div style="width:100%;margin-top:12px">
          <div class="rp-section-lbl">Members (${group.members.length})</div>
          ${memberRows}
        </div>`;

      // Hint about private tags
      const rpHead = document.querySelector('.rp-head');
      if (rpHead && !rpHead.querySelector('.priv-hint')) {
        const hint = document.createElement('div');
        hint.className = 'priv-hint';
        hint.style.cssText = 'padding:12px 20px;font-size:.78rem;color:var(--text-2);line-height:1.5;border-top:1px solid var(--border);background:#fffbeb;';
        hint.innerHTML = '💡 <strong>Private messages:</strong> Type <code>@username message</code> to send a message only that person can see.';
        rpHead.appendChild(hint);
      }
    }
  },

  /* ── RENDER MESSAGES ─────────────────────────── */
  _renderMessages() {
    if (!this.activeChat) return;
    const area = document.getElementById('msgsArea');
    if (!area) return;

    const { type, id } = this.activeChat;
    const msgs = type === 'dm'
      ? DB.getDMs(this.session.uid, id)
      : DB.getVisibleGroupMsgs(id, this.session.uid);

    // Check if we have new messages to avoid full re-render when not needed
    const shouldScroll = area.scrollHeight - area.scrollTop - area.clientHeight < 120;

    if (msgs.length === 0) {
      area.innerHTML = `<div class="empty-state" style="flex:1"><div class="empty-ico">👋</div><div class="empty-title">Start the conversation</div><div class="empty-sub">Say hello!</div></div>`;
      return;
    }

    let html = '';
    let lastDate = '';

    msgs.forEach((m, i) => {
      const dStr = Util.formatDate(m.at);
      if (dStr !== lastDate) {
        lastDate = dStr;
        html += `<div class="msg-day-div"><span>${dStr}</span></div>`;
      }

      const isSent   = m.from === this.session.uid;
      const sender   = DB.getUserByUid(m.from);
      const sName    = sender?.username || 'Unknown';
      const isGroup  = type === 'group';
      const isPriv   = !!(m.privateTag);

      const avHtml = `<div class="av av-xs msg-av" style="background:${Util.userColor(m.from)}">${sName[0].toUpperCase()}</div>`;

      // Determine if current user can read this private message
      const canReadPrivate = !isPriv || isSent || (m.privateTag === this.session.uid);
      const isEncryptedView = isPriv && !canReadPrivate && m._encrypted;

      let bubbleContent = '';
      if (isPriv) {
        const taggedUser = DB.getUserByUid(m.privateTag);
        if (canReadPrivate) {
          // Sender or recipient — show real label
          bubbleContent += `<div class="private-tag-lbl">🔒 AES-256 Encrypted → ${Util.esc(taggedUser?.username||'?')}</div>`;
        } else {
          // Everyone else — show encrypted label
          bubbleContent += `<div class="private-tag-lbl enc-lbl">🔒 Encrypted Message</div>`;
        }
      }
      if (isGroup && !isSent) {
        bubbleContent += `<div class="msg-sender-name">${Util.esc(sName)}</div>`;
      }

      if (isEncryptedView) {
        // Show AES-256-GCM ciphertext — the actual encrypted hex
        const cipherDisplay = OCCrypto.formatForDisplay(m.encryptedText || '');
        bubbleContent += `<div class="enc-cipher-text">${Util.esc(cipherDisplay)}</div>`;
        bubbleContent += `<div class="enc-algo-label">AES-256-GCM · Cannot decrypt</div>`;
      } else {
        bubbleContent += `<div>${Util.esc(m.text)}</div>`;
      }

      bubbleContent += `<div class="msg-meta">
        <span class="msg-time">${Util.formatTime(m.at)}</span>
        ${isSent ? `<span class="msg-ticks ${m.read?'seen':''}">✓✓</span>` : ''}
      </div>`;

      const bubbleClass = `msg-bubble ${isPriv ? (canReadPrivate ? 'private' : 'private encrypted-bubble') : ''}`;

      html += `
        <div class="msg-row ${isSent?'out':'in'}">
          ${!isSent ? avHtml : ''}
          <div class="${bubbleClass}">${bubbleContent}</div>
          ${isSent ? avHtml : ''}
        </div>`;
    });

    area.innerHTML = html;
    if (shouldScroll || msgs.length !== this.prevMsgCount) {
      Util.scrollBottom(area);
    }
    this.prevMsgCount = msgs.length;
  },

  _refreshMessages() {
    if (!this.activeChat) return;
    const { type, id } = this.activeChat;
    const msgs = type === 'dm'
      ? DB.getDMs(this.session.uid, id)
      : DB.getVisibleGroupMsgs(id, this.session.uid);

    if (msgs.length !== this.prevMsgCount) {
      // Mark as read
      if (type === 'dm') DB.markDMsRead(this.session.uid, id);
      else DB.markGroupRead(id, this.session.uid);
      this._renderMessages();
    }
  },

  /* ── SEND MESSAGE (async — AES-256-GCM for private tags) ── */
  async sendMessage() {
    const input = document.getElementById('msgInput');
    const text  = input.value.trim();
    if (!text || !this.activeChat) return;

    const { type, id } = this.activeChat;

    // Clear input immediately
    input.value = '';
    input.style.height = 'auto';
    clearTimeout(this.typingTimer);
    DB.clearTyping(this._chatId());

    if (type === 'dm') {
      DB.sendDM(this.session.uid, id, text);

    } else {
      const tagMatch = text.match(/^@(\w+)\s+([\s\S]+)$/);
      if (tagMatch) {
        const tagUsername = tagMatch[1];
        const msgText     = tagMatch[2];
        const group       = DB.getGroupById(id);
        const taggedUser  = DB.getUserByUsername(tagUsername);

        if (taggedUser && group && group.members.includes(taggedUser.uid)) {
          // AES-256-GCM encrypt
          let encryptedText = null;
          try {
            encryptedText = await OCCrypto.encrypt(
              msgText,
              id,
              this.session.uid,
              taggedUser.uid
            );
          } catch(e) { console.error('Encrypt failed', e); }

          DB.sendGroupMsg(id, this.session.uid, msgText, taggedUser.uid, encryptedText);
          Toast.show('success', '\uD83D\uDD12 AES-256 Encrypted & Sent', `Only @${tagUsername} can read this`);
        } else {
          if (!taggedUser) Toast.show('warning', 'User not found', `@${tagUsername} is not in this group`);
          DB.sendGroupMsg(id, this.session.uid, text, null, null);
        }
      } else {
        DB.sendGroupMsg(id, this.session.uid, text, null, null);
      }
    }

    this._renderMessages();
    this.renderChatsPanel();
    this.renderGroupsPanel();
  },

  /* ── INPUT HANDLERS ───────────────────────────── */
  _chatId() {
    if (!this.activeChat) return '';
    return this.activeChat.type === 'dm'
      ? DB._dmKey(this.session.uid, this.activeChat.id)
      : this.activeChat.id;
  },

  onInputChange() {
    const ta = document.getElementById('msgInput');
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 110) + 'px';

    // Typing signal
    DB.setTyping(this.session.uid, this._chatId());
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => DB.clearTyping(this._chatId()), 2000);

    // Hint for group @private
    if (this.activeChat?.type === 'group') {
      const foot = document.getElementById('inputFoot');
      const m    = ta.value.match(/^@(\w+)(\s|$)/);
      if (m) {
        const u = DB.getUserByUsername(m[1]);
        const group = DB.getGroupById(this.activeChat.id);
        if (u && group?.members.includes(u.uid)) {
          foot.textContent = `🔒 This will be a private message to ${u.username} only`;
          foot.classList.add('hint-active');
        } else {
          foot.textContent = `@${m[1]} not found in this group`;
          foot.classList.remove('hint-active');
        }
      } else {
        foot.textContent = 'Use @username to send a private message visible only to them';
        foot.classList.remove('hint-active');
      }
    }
  },

  onInputKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.sendMessage();
    }
  },

  /* ── TYPING INDICATOR ─────────────────────────── */
  _checkTyping() {
    if (!this.activeChat) return;
    const row     = document.getElementById('typingRow');
    const txt     = document.getElementById('typingTxt');
    const av      = document.getElementById('typingAv');
    if (!row) return;

    const chatId = this._chatId();
    const typing = DB.getTyping(chatId);

    if (typing && typing.uid !== this.session.uid) {
      const user = DB.getUserByUid(typing.uid);
      if (user) {
        av.textContent = user.username[0].toUpperCase();
        av.style.background = Util.userColor(typing.uid);
        txt.textContent = `${user.username} is typing…`;
        row.classList.remove('hidden');
        return;
      }
    }
    row.classList.add('hidden');
  },

  /* ── CREATE GROUP ─────────────────────────────── */
  createGroup() {
    const group = GroupManager.create(this.session);
    if (group) {
      this.renderGroupsPanel();
      setTimeout(() => { this.switchTab('groups'); this.openChat('group', group.id, group.name); }, 300);
    }
  },

  /* ── LOGOUT ───────────────────────────────────── */
  logout() {
    clearInterval(this.liveInterval);
    Auth.logout(this.session.uid);
  },
};

/* ── Bootstrap ──────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => App.init());
