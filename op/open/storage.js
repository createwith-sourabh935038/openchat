/* ═══════════════════════════════════════════════════
   storage.js  —  OpenChat Data Layer
   All localStorage read/write operations
   ═══════════════════════════════════════════════════ */

const DB = {

  /* ── Helpers ─────────────────────────────────────── */
  _get(key, def = null) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; }
    catch { return def; }
  },
  _set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch { return false; }
  },

  /* ── Session ──────────────────────────────────────── */
  getSession()          { return this._get('oc_sess'); },
  setSession(data)      { this._set('oc_sess', data); },
  clearSession()        { localStorage.removeItem('oc_sess'); },
  hasSession()          { const s = this.getSession(); return !!(s && s.uid); },

  /* ── Users ────────────────────────────────────────── */
  getUsers()            { return this._get('oc_users', {}); },
  _saveUsers(u)         { this._set('oc_users', u); },

  createUser({ uid, username, email, password }) {
    const users = this.getUsers();
    users[uid] = { uid, username, email, password, createdAt: Date.now(), online: false, lastSeen: Date.now() };
    this._saveUsers(users);
    return users[uid];
  },

  getUserByUid(uid)     { return this.getUsers()[uid] || null; },
  getUserByEmail(email) { return Object.values(this.getUsers()).find(u => u.email.toLowerCase() === email.toLowerCase()) || null; },
  getUserByUsername(uname) { return Object.values(this.getUsers()).find(u => u.username.toLowerCase() === uname.toLowerCase()) || null; },

  getAllUsers()          { return Object.values(this.getUsers()); },
  getUsersExcept(uid)   { return Object.values(this.getUsers()).filter(u => u.uid !== uid); },

  searchUsers(query, excludeUid) {
    if (!query || query.length < 1) return [];
    const q = query.toLowerCase();
    return Object.values(this.getUsers())
      .filter(u => u.uid !== excludeUid && u.username.toLowerCase().startsWith(q));
  },

  updateOnlineStatus(uid, online) {
    const users = this.getUsers();
    if (users[uid]) {
      users[uid].online = online;
      users[uid].lastSeen = Date.now();
      this._saveUsers(users);
    }
  },

  isUsernameTaken(uname) {
    return Object.values(this.getUsers()).some(u => u.username.toLowerCase() === uname.toLowerCase());
  },
  isEmailTaken(email) {
    return Object.values(this.getUsers()).some(u => u.email.toLowerCase() === email.toLowerCase());
  },

  /* ── Friends ──────────────────────────────────────── */
  getFriends(uid)         { return this._get(`oc_fr_${uid}`, []); },
  _saveFriends(uid, arr)  { this._set(`oc_fr_${uid}`, arr); },

  addFriend(uid, fuid) {
    const list = this.getFriends(uid);
    if (!list.includes(fuid)) { list.push(fuid); this._saveFriends(uid, list); }
  },
  areFriends(uid1, uid2) { return this.getFriends(uid1).includes(uid2); },
  removeFriend(uid, fuid) {
    const list = this.getFriends(uid).filter(id => id !== fuid);
    this._saveFriends(uid, list);
  },

  /* ── Friend Requests ──────────────────────────────── */
  getRequests(uid)        { return this._get(`oc_req_${uid}`, []); },
  _saveRequests(uid, arr) { this._set(`oc_req_${uid}`, arr); },

  sendRequest(fromUid, toUid) {
    const reqs = this.getRequests(toUid);
    if (reqs.find(r => r.from === fromUid)) return false; // already sent
    reqs.push({ from: fromUid, at: Date.now() });
    this._saveRequests(toUid, reqs);
    return true;
  },

  hasSentRequest(fromUid, toUid) {
    return this.getRequests(toUid).some(r => r.from === fromUid);
  },
  hasIncomingRequest(myUid, fromUid) {
    return this.getRequests(myUid).some(r => r.from === fromUid);
  },

  acceptRequest(myUid, fromUid) {
    this.addFriend(myUid, fromUid);
    this.addFriend(fromUid, myUid);
    const reqs = this.getRequests(myUid).filter(r => r.from !== fromUid);
    this._saveRequests(myUid, reqs);
    const me = this.getUserByUid(myUid);
    this.addNotification(fromUid, {
      type: 'req_accepted', uid: myUid,
      text: `${me?.username} accepted your friend request!`,
      at: Date.now(),
    });
  },

  declineRequest(myUid, fromUid) {
    const reqs = this.getRequests(myUid).filter(r => r.from !== fromUid);
    this._saveRequests(myUid, reqs);
  },

  getPendingRequestCount(uid) { return this.getRequests(uid).length; },

  /* ── DM Messages ──────────────────────────────────── */
  _dmKey(uid1, uid2)      { return `oc_dm_${[uid1, uid2].sort().join('_')}`; },
  getDMs(uid1, uid2)      { return this._get(this._dmKey(uid1, uid2), []); },
  _saveDMs(uid1, uid2, msgs) { this._set(this._dmKey(uid1, uid2), msgs); },

  sendDM(fromUid, toUid, text) {
    const msgs = this.getDMs(fromUid, toUid);
    const msg = { id: `dm_${Date.now()}_${Math.random().toString(36).slice(2)}`, from: fromUid, text, at: Date.now(), read: false };
    msgs.push(msg);
    this._saveDMs(fromUid, toUid, msgs);
    this.addNotification(toUid, { type: 'dm', uid: fromUid, text: this.getUserByUid(fromUid)?.username + ': ' + text.slice(0,60), at: Date.now(), chatId: this._dmKey(fromUid, toUid) });
    return msg;
  },

  markDMsRead(myUid, otherUid) {
    const msgs = this.getDMs(myUid, otherUid);
    const updated = msgs.map(m => m.from !== myUid ? { ...m, read: true } : m);
    this._saveDMs(myUid, otherUid, updated);
  },

  getUnreadDMCount(myUid, otherUid) {
    return this.getDMs(myUid, otherUid).filter(m => m.from !== myUid && !m.read).length;
  },

  /* ── Group Messages ───────────────────────────────── */
  getGroupMsgs(gid)         { return this._get(`oc_gm_${gid}`, []); },
  _saveGroupMsgs(gid, msgs) { this._set(`oc_gm_${gid}`, msgs); },

  sendGroupMsg(gid, fromUid, text, privateToUid = null, encryptedText = null) {
    const msgs = this.getGroupMsgs(gid);
    const msg = {
      id: `gm_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      from: fromUid,
      text,                          // plaintext — only for sender + recipient
      encryptedText: encryptedText,  // AES-256-GCM ciphertext — shown to everyone else
      at: Date.now(),
      privateTag: privateToUid,
      readBy: [fromUid],
    };
    msgs.push(msg);
    this._saveGroupMsgs(gid, msgs);
    const group = this.getGroupById(gid);
    if (group) {
      const sender = this.getUserByUid(fromUid);
      const targets = privateToUid
        ? [privateToUid]
        : group.members.filter(uid => uid !== fromUid);
      targets.forEach(uid => {
        const notifText = privateToUid
          ? `🔒 Private from ${sender?.username} in ${group.name}`
          : `${sender?.username} in ${group.name}: ${text.slice(0,50)}`;
        this.addNotification(uid, { type: 'group', uid: fromUid, gid, text: notifText, at: Date.now() });
      });
    }
    return msg;
  },

  getVisibleGroupMsgs(gid, myUid) {
    return this.getGroupMsgs(gid).map(m => {
      if (!m.privateTag) return m;
      const canSeeReal = (m.privateTag === myUid || m.from === myUid);
      if (canSeeReal) {
        return { ...m, _isPrivate: true, _canRead: true };
      } else {
        // Show AES-256 ciphertext to everyone else
        return {
          ...m,
          text: m.encryptedText || m.text,
          _isPrivate: true,
          _canRead: false,
          _encrypted: true,
        };
      }
    });
  },

  getUnreadGroupCount(gid, myUid) {
    return this.getGroupMsgs(gid).filter(m => {
      if (m.from === myUid) return false;
      if (m.privateTag && m.privateTag !== myUid) return false;
      return !m.readBy?.includes(myUid);
    }).length;
  },

  markGroupRead(gid, myUid) {
    const msgs = this.getGroupMsgs(gid).map(m => {
      if (m.from === myUid) return m;
      if (m.privateTag && m.privateTag !== myUid) return m;
      if (!m.readBy?.includes(myUid)) return { ...m, readBy: [...(m.readBy||[]), myUid] };
      return m;
    });
    this._saveGroupMsgs(gid, msgs);
  },

  /* ── Groups ───────────────────────────────────────── */
  getGroups()             { return this._get('oc_groups', []); },
  _saveGroups(groups)     { this._set('oc_groups', groups); },
  getGroupById(id)        { return this.getGroups().find(g => g.id === id) || null; },
  getMyGroups(uid)        { return this.getGroups().filter(g => g.members.includes(uid)); },

  createGroup({ name, description, members, createdBy, image }) {
    const groups = this.getGroups();
    const group = {
      id: `g_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      name, description: description || '', members, createdBy, image: image || null,
      createdAt: Date.now(),
    };
    groups.push(group);
    this._saveGroups(groups);
    // Notify all members except creator
    const creator = this.getUserByUid(createdBy);
    members.filter(uid => uid !== createdBy).forEach(uid => {
      this.addNotification(uid, { type: 'group_invite', uid: createdBy, gid: group.id, text: `${creator?.username} added you to group "${name}"`, at: Date.now() });
    });
    // System message
    this.sendGroupMsg(group.id, createdBy, `👋 ${creator?.username} created this group. Say hello!`);
    return group;
  },

  /* ── Notifications ────────────────────────────────── */
  getNotifications(uid)   { return this._get(`oc_notif_${uid}`, []); },
  _saveNotifs(uid, notifs){ this._set(`oc_notif_${uid}`, notifs); },

  addNotification(uid, notif) {
    const notifs = this.getNotifications(uid);
    notifs.unshift({ ...notif, id: `n_${Date.now()}_${Math.random().toString(36).slice(2)}`, read: false });
    // Keep max 50
    this._saveNotifs(uid, notifs.slice(0, 50));
  },

  markNotifsRead(uid) {
    const notifs = this.getNotifications(uid).map(n => ({ ...n, read: true }));
    this._saveNotifs(uid, notifs);
  },

  getUnreadNotifCount(uid) {
    const reqCount = this.getRequests(uid).length;
    const notifCount = this.getNotifications(uid).filter(n => !n.read).length;
    return reqCount + notifCount;
  },

  /* ── Typing status (sessionStorage per tab) ─────── */
  setTyping(fromUid, chatId) {
    sessionStorage.setItem(`oc_typing_${chatId}`, JSON.stringify({ uid: fromUid, at: Date.now() }));
  },
  clearTyping(chatId) {
    sessionStorage.removeItem(`oc_typing_${chatId}`);
  },
  getTyping(chatId) {
    try {
      const d = JSON.parse(sessionStorage.getItem(`oc_typing_${chatId}`));
      if (!d) return null;
      if (Date.now() - d.at > 3000) return null;
      return d;
    } catch { return null; }
  },
};
