/* ═══════════════════════════════════════════════════
   auth.js  —  Authentication helpers
   ═══════════════════════════════════════════════════ */

const Auth = {
  requireAuth() {
    if (!DB.hasSession()) { window.location.href = 'login.html'; return null; }
    return DB.getSession();
  },

  requireGuest() {
    if (DB.hasSession()) { window.location.href = 'dashboard.html'; }
  },

  signup({ username, email, password }) {
    username = username.trim();
    email    = email.trim().toLowerCase();

    if (username.length < 3)           return { ok: false, msg: 'Username must be at least 3 characters.' };
    if (!/^[a-zA-Z0-9_]+$/.test(username)) return { ok: false, msg: 'Username can only contain letters, numbers and underscores.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, msg: 'Please enter a valid email address.' };
    if (password.length < 6)           return { ok: false, msg: 'Password must be at least 6 characters.' };
    if (DB.isUsernameTaken(username))  return { ok: false, msg: 'Username is already taken.' };
    if (DB.isEmailTaken(email))        return { ok: false, msg: 'Email is already registered.' };

    const uid  = `u_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const user = DB.createUser({ uid, username, email, password });
    return { ok: true, user };
  },

  login(emailOrUsername, password) {
    const byEmail = DB.getUserByEmail(emailOrUsername);
    const byUname = DB.getUserByUsername(emailOrUsername);
    const user    = byEmail || byUname;

    if (!user)                  return { ok: false, msg: 'No account found with that email or username.' };
    if (user.password !== password) return { ok: false, msg: 'Incorrect password.' };

    DB.setSession({ uid: user.uid, username: user.username, email: user.email });
    DB.updateOnlineStatus(user.uid, true);
    return { ok: true, user };
  },

  logout(uid) {
    DB.updateOnlineStatus(uid, false);
    DB.clearSession();
    window.location.href = 'login.html';
  },
};