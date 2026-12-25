import { useCallback, useEffect, useState } from 'react';
import { UserPlus, KeyRound, UserX, UserCheck, Trash2, RefreshCw, X, Users, ShieldCheck, Building, LogOut, Pencil, ArrowLeftRight } from 'lucide-react';
import { auth } from '../../firebase';
import { listTeamMembers, teamAction, requestPasswordReset, logAuditEvent } from '../../firebaseService';
import { DEFAULT_ACCESS } from '../../utils/accessModel';
import { subscribeToAccessConfig, getActiveAccessConfig } from '../../services/accessConfig';
import RolesTab from './RolesTab';
import TeamsTab from './TeamsTab';
import './team-panel.css';
import { useConfirm } from '../ui';

const ERRORS = {
  self: ['مينفعش تغيّر صلاحياتك أو توقف حسابك بنفسك. خلي مدير عام تاني يعملها.', "You can't change your own access."],
  'last-admin': ['ده آخر مدير عام نشط. ضيف مدير عام تاني الأول.', 'This is the last active super admin.'],
  'email-exists': ['الإيميل ده عليه حساب بالفعل.', 'That email already has an account.'],
  'invalid-email': ['الإيميل مش صحيح.', 'Invalid email.'],
  'bad-request': ['البيانات ناقصة أو مش صحيحة.', 'Missing or invalid details.'],
  forbidden: ['الشاشة دي للمدير العام بس.', 'Super admin only.'],
  unauthenticated: ['سجّل دخول تاني.', 'Please sign in again.'],
  'not-found': ['الحساب ده مش موجود.', 'Account not found.'],
  network: ['مفيش اتصال، جرّب تاني.', 'Network error, try again.'],
  quota: ['قاعدة البيانات وصلت للحد اليومي المجاني للقراءة، فقائمة الفريق مش هتتحمّل لحد ما الحد يتجدد الساعة 9 الصبح بتوقيت مصر. الحسابات نفسها شغالة عادي.', 'The database hit its free daily read limit; the team list loads again after the daily reset (9:00 Cairo).'],
  'auth-error': ['خدمة الحسابات مردتش، جرّب تاني بعد دقيقة.', 'The accounts service did not answer; try again in a minute.']
};
const errorText = (code, isAr) => (ERRORS[code] || ['حصل خطأ، جرّب تاني.', 'Something went wrong.'])[isAr ? 0 : 1];

const fmtDate = (iso, isAr) => (iso ? new Date(iso).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function NotConfigured({ isAr, noApi }) {
  return (
    <div className="tm-card tm-setup">
      <h3>{isAr ? 'الشاشة محتاجة خطوة تفعيل مرة واحدة' : 'One-time setup needed'}</h3>
      {noApi ? (
        <p>{isAr ? 'الشاشة دي بتشتغل على الموقع المنشور على Vercel بس (مش النسخة المحلية).' : 'This screen works on the deployed Vercel site only.'}</p>
      ) : (
        <ol>
          <li>{isAr ? 'من Firebase Console ← Project settings ← Service accounts ← Generate new private key.' : 'Firebase Console → Project settings → Service accounts → Generate new private key.'}</li>
          <li>{isAr ? 'في Vercel ← Settings ← Environment Variables ضيف متغير اسمه FIREBASE_SERVICE_ACCOUNT وقيمته محتوى ملف الـ JSON كله.' : 'Vercel → Settings → Environment Variables: add FIREBASE_SERVICE_ACCOUNT with the whole JSON file as its value.'}</li>
          <li>{isAr ? 'Save وبعدها Redeploy.' : 'Save, then Redeploy.'}</li>
        </ol>
      )}
      <p className="tm-warn">{isAr ? 'المفتاح ده سرّي: متبعتهوش في شات أو إيميل لأي حد، حطه في Vercel بس.' : 'This key is secret: only paste it into Vercel, never into chat or email.'}</p>
    </div>
  );
}

function AddMemberModal({ isAr, roles = [], teams = [], busy, onClose, onSubmit }) {
  const [form, setForm] = useState({ email: '', name: '', role: roles[0]?.id || 'sales_agent', desk: teams[0]?.id || '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());

  return (
    <div className="tm-overlay" role="dialog" aria-modal="true" aria-labelledby="tm-add-title" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="tm-modal" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) onSubmit(form); }}>
        <div className="tm-modal-head">
          <h3 id="tm-add-title">{isAr ? 'إضافة عضو للفريق' : 'Add a team member'}</h3>
          <button type="button" className="tm-icon-btn" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'} disabled={busy}><X size={18} /></button>
        </div>
        <label className="tm-field">
          <span>{isAr ? 'الإيميل' : 'Email'}</span>
          <input type="email" dir="ltr" required autoFocus value={form.email} onChange={set('email')} placeholder="name@example.com" />
        </label>
        <label className="tm-field">
          <span>{isAr ? 'الاسم' : 'Name'}</span>
          <input type="text" value={form.name} onChange={set('name')} maxLength={80} />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="tm-field">
            <span>{isAr ? 'الدور والصلاحيات' : 'Role'}</span>
            <select value={form.role} onChange={set('role')}>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.icon} {isAr ? r.name_ar : r.name_en}</option>)}
            </select>
          </label>
          <label className="tm-field">
            <span>{isAr ? 'فريق المبيعات (النطاق)' : 'Sales Team / Desk'}</span>
            <select value={form.desk} onChange={set('desk')}>
              <option value="">{isAr ? 'بدون فريق (عام)' : 'General / No desk'}</option>
              {teams.filter((t) => t.active).map((t) => (
                <option key={t.id} value={t.id}>{isAr ? t.name_ar : t.name_en}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="tm-note">
          {isAr
            ? 'هيوصله إيميل فيه لينك يختار منه الباسورد بتاعه، وبعدها يدخل لوحة التحكم بالإيميل والباسورد ده.'
            : 'They get an email to set their password, then sign in with it.'}
        </p>
        <div className="tm-modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>{isAr ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
            <UserPlus size={16} /> {busy ? (isAr ? 'جاري الإضافة…' : 'Adding…') : (isAr ? 'إضافة وإرسال الإيميل' : 'Add & send email')}
          </button>
        </div>
      </form>
    </div>
  );
}

function EditMemberModal({ isAr, member, self, busy, onClose, onSubmit }) {
  const [name, setName] = useState(member.name || '');
  const [email, setEmail] = useState(member.email || '');
  const cleanName = name.replace(/\s+/g, ' ').trim();
  const cleanEmail = email.trim().toLowerCase();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
  const nameChanged = cleanName !== (member.name || '');
  const emailChanged = cleanEmail !== String(member.email || '').toLowerCase();
  const valid = emailOk && cleanName.length > 0 && (nameChanged || emailChanged);
  return (
    <div className="tm-overlay" role="dialog" aria-modal="true" aria-labelledby="tm-edit-title" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="tm-modal" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) onSubmit({ name: nameChanged ? cleanName : undefined, email: emailChanged ? cleanEmail : undefined }); }}>
        <div className="tm-modal-head">
          <h3 id="tm-edit-title">{isAr ? 'تعديل بيانات العضو' : 'Edit member'}</h3>
          <button type="button" className="tm-icon-btn" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'} disabled={busy}><X size={18} /></button>
        </div>
        <label className="tm-field">
          <span>{isAr ? 'الاسم' : 'Name'}</span>
          <input type="text" autoFocus required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <label className="tm-field">
          <span>{isAr ? 'الإيميل (للدخول)' : 'Sign-in email'}</span>
          <input type="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {emailChanged && (
          <p className="tm-note">
            {self
              ? (isAr ? 'هتخرج من حسابك وتدخل بالإيميل الجديد والباسورد الحالي.' : 'You will be signed out and sign in with the new email and your current password.')
              : (isAr ? 'هيتسجّل خروجه من كل الأجهزة، ويدخل بالإيميل الجديد والباسورد الحالي. لو مش فاكره ابعتله لينك الباسورد على الإيميل الجديد.' : 'They are signed out everywhere and sign in with the new email and their current password.')}
          </p>
        )}
        <p className="tm-note">{isAr ? 'الاسم الجديد بيظهر من دلوقتي في القوائم. العملاء والمهام القديمة بتفضل بالاسم اللي اتسجّلت بيه.' : 'The new name shows in lists from now on; past records keep the name they were saved with.'}</p>
        <div className="tm-modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>{isAr ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-primary" disabled={!valid || busy}>{busy ? (isAr ? 'جاري الحفظ…' : 'Saving…') : (isAr ? 'حفظ' : 'Save')}</button>
        </div>
      </form>
    </div>
  );
}

/** Stopping or removing someone: who takes their open clients and tasks */
function LeaveModal({ isAr, member, action, openCount, colleagues, busy, onClose, onSubmit }) {
  const [to, setTo] = useState('team');
  const name = member.name || member.email;
  const remove = action === 'remove';
  const title = action === 'handover' ? (isAr ? `نقل عملاء ${name}` : `Move ${name}'s clients`)
    : remove ? (isAr ? `شيل ${name} من الفريق` : `Remove ${name}`) : (isAr ? `إيقاف حساب ${name}` : `Disable ${name}`);
  return (
    <div className="tm-overlay" role="dialog" aria-modal="true" aria-labelledby="tm-leave-title" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="tm-modal" onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit(to); }}>
        <div className="tm-modal-head">
          <h3 id="tm-leave-title">{title}</h3>
          <button type="button" className="tm-icon-btn" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'} disabled={busy}><X size={18} /></button>
        </div>
        {action !== 'handover' && <p className="tm-note">{isAr ? 'هيخرج من لوحة التحكم فورًا، ومش هيقدر يدخل تاني.' : 'They are signed out now and cannot sign in again.'}</p>}
        <label className="tm-field">
          <span>{isAr ? 'مين ياخد عملاءه ومهامه المفتوحة؟' : 'Who takes their open clients and tasks?'}</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} disabled={busy}>
            <option value="team">{isAr ? 'قايمة الفريق (أي زميل يستلمهم)' : "The team's queue"}</option>
            {colleagues.map((m) => <option key={m.uid} value={m.uid}>{m.name || m.email}</option>)}
          </select>
        </label>
        <p className="tm-note">
          {isAr
            ? `${openCount ? `معاه ${openCount} عميل مفتوح على الأقل. ` : ''}العملاء اللي اتقفلوا أو اتخسروا بيفضلوا باسمه في التقارير.${to === 'team' ? ' مهامه المفتوحة هتيجي لك إنت.' : ''}`
            : `Won and lost clients keep their name.${to === 'team' ? ' Their open tasks come to you.' : ''}`}
        </p>
        <div className="tm-modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>{isAr ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? (isAr ? 'جاري النقل…' : 'Moving…') : action === 'handover' ? (isAr ? 'انقل العملاء' : 'Move clients') : remove ? (isAr ? 'شيله وانقل العملاء' : 'Remove and move') : (isAr ? 'أوقفه وانقل العملاء' : 'Disable and move')}</button>
        </div>
      </form>
    </div>
  );
}

export default function TeamPanel({ lang = 'ar', leads = [], triggerToast }) {
  const isAr = lang === 'ar';
  const confirm = useConfirm();
  const [subTab, setSubTab] = useState('members'); // 'members' | 'roles' | 'teams'
  const [members, setMembers] = useState(undefined); // undefined = loading
  const [loadError, setLoadError] = useState(null);
  const [busyUid, setBusyUid] = useState(null);
  const [adding, setAdding] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [editing, setEditing] = useState(null); // the member whose name / email is open
  const [editBusy, setEditBusy] = useState(false);
  const me = auth?.currentUser?.uid;

  const [accessConfig, setAccessConfig] = useState(() => getActiveAccessConfig() || DEFAULT_ACCESS);
  useEffect(() => subscribeToAccessConfig(setAccessConfig), []);

  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((k) => k + 1), []);
  const [syncing, setSyncing] = useState(false);

  const resync = async () => {
    setSyncing(true);
    const res = await teamAction({ action: 'resync' });
    setSyncing(false);
    if (res.ok) {
      setMembers(res.members);
      if (res.access) setAccessConfig(res.access);
      setLoadError(null);
    } else {
      triggerToast?.(errorText(res.error, isAr), 'error');
    }
  };

  useEffect(() => {
    let alive = true;
    listTeamMembers().then((res) => {
      if (!alive) return;
      setMembers(res.ok ? res.members : null);
      if (res.ok && res.access) setAccessConfig(res.access);
      setLoadError(res.ok ? null : res.error);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  const toast = (msg, type = 'success') => triggerToast?.(msg, type);
  const audit = (actionType, targetId, details) => logAuditEvent({ actionType, targetCollection: 'team', targetId, details }).catch(() => {});

  const sendPasswordLink = async (m) => {
    try {
      await requestPasswordReset(m.email, lang);
      toast(isAr ? `اتبعت لينك الباسورد على ${m.email}` : `Password link sent to ${m.email}`);
      audit('TEAM_PASSWORD_LINK_SENT', m.uid, { email: m.email });
    } catch {
      toast(isAr ? 'ماقدرناش نبعت الإيميل، جرّب تاني' : 'Could not send the email', 'error');
    }
  };

  const act = async (m, action, extra = {}) => {
    if (action === 'signout' && !await confirm({ message: isAr ? `تسجيل خروج ${m.name || m.email} من كل الأجهزة؟ هيطلب منه يدخل الإيميل والباسورد تاني، وصلاحياته هتتحدث.` : `Sign ${m.email} out everywhere? They will sign in again with their current access.`, tone: 'danger' })) return;
    setBusyUid(m.uid);
    const res = await teamAction({ action, uid: m.uid, ...extra });
    setBusyUid(null);
    if (!res.ok) { toast(errorText(res.error, isAr), 'error'); return; }
    const done = {
      role: isAr ? 'تم تحديث الدور والفريق — هيطلب منه يسجّل دخول تاني' : 'Role and desk updated — they will sign in again',
      signout: isAr ? 'اتعمل تسجيل خروج — هيدخل بياناته تاني' : 'Signed out — they will sign in again',
      enable: isAr ? 'الحساب اتفعّل' : 'Account enabled'
    }[action];
    toast(done);
    audit(`TEAM_${action.toUpperCase()}`, m.uid, { email: m.email, from: m.role, ...extra });
    load();
  };

  // Stop their access first, then move the clients; they leave the list only once every client has moved
  const [leaving, setLeaving] = useState(null); // { member, action }
  const [leaveBusy, setLeaveBusy] = useState(false);
  const leave = async (to) => {
    const { member: m, action } = leaving;
    setLeaveBusy(true);
    const stop = (error, stage) => {
      setLeaveBusy(false);
      setLeaving(null);
      const why = error ? errorText(error, isAr) : (isAr ? 'في عملاء ما اتنقلوش' : 'Some clients did not move');
      toast(stage === 'access' ? why : (isAr ? `${why}. الحساب واقف، وتقدر تكمّل من زرار «نقل عملاءه».` : `${why}. The account is disabled; use “Move clients” to finish.`), 'error');
      load();
    };
    if (action !== 'handover' && !m.disabled) {
      const off = await teamAction({ action: 'disable', uid: m.uid });
      if (!off.ok) { stop(off.error, 'access'); return; }
      audit('TEAM_DISABLE', m.uid, { email: m.email, from: m.role });
    }
    const res = await teamAction({ action: 'handover', uid: m.uid, to });
    if (!res.ok || res.moved?.left) { stop(res.ok ? null : res.error, 'clients'); return; }
    audit('TEAM_HANDOVER', m.uid, { email: m.email, to, leads: res.moved.leads, tasks: res.moved.tasks });
    if (action === 'remove') {
      const gone = await teamAction({ action: 'remove', uid: m.uid });
      if (!gone.ok) { stop(gone.error, 'access'); return; }
      audit('TEAM_REMOVE', m.uid, { email: m.email, from: m.role });
    }
    setLeaveBusy(false);
    setLeaving(null);
    const head = { disable: isAr ? 'الحساب اتوقف. ' : 'Account disabled. ', remove: isAr ? 'اتشال من الفريق. ' : 'Removed. ', handover: '' }[action];
    toast(isAr ? `${head}اتنقل ${res.moved.leads} عميل و${res.moved.tasks} مهمة` : `${head}${res.moved.leads} clients and ${res.moved.tasks} tasks moved`);
    load();
  };

  const [signingOutAll, setSigningOutAll] = useState(false);
  const signOutAll = async () => {
    const targets = (members || []).filter((m) => m.uid !== me && !m.disabled);
    if (!targets.length) return;
    if (!await confirm({ message: isAr ? `تسجيل خروج ${targets.length} موظف من كل الأجهزة؟ كل واحد هيدخل الإيميل والباسورد تاني وصلاحياته هتتحدث.` : `Sign ${targets.length} members out everywhere?`, tone: 'danger' })) return;
    setSigningOutAll(true);
    let failed = 0;
    for (const m of targets) {
      const res = await teamAction({ action: 'signout', uid: m.uid });
      if (res.ok) audit('TEAM_SIGNOUT', m.uid, { email: m.email, bulk: true });
      else failed += 1;
    }
    setSigningOutAll(false);
    toast(failed
      ? (isAr ? `اتعمل خروج لـ ${targets.length - failed} وفشل ${failed}` : `${targets.length - failed} signed out, ${failed} failed`)
      : (isAr ? `اتعمل تسجيل خروج لـ ${targets.length} موظف` : `${targets.length} members signed out`), failed ? 'error' : undefined);
  };

  const add = async (form) => {
    setAddBusy(true);
    const res = await teamAction({
      action: 'add',
      email: form.email.trim(),
      name: form.name.trim(),
      role: form.role,
      desk: form.desk || ''
    });
    if (!res.ok) { setAddBusy(false); toast(errorText(res.error, isAr), 'error'); return; }
    audit('TEAM_ADD', res.uid, { email: form.email.trim().toLowerCase(), role: form.role, desk: form.desk, created: res.created });
    if (res.needsPassword) {
      try { await requestPasswordReset(form.email.trim(), lang); } catch { /* ignore */ }
    }
    setAddBusy(false);
    setAdding(false);
    toast(res.needsPassword
      ? (isAr ? `اتضاف، واتبعتله إيميل يختار منه الباسورد على ${form.email.trim()}` : 'Added; a set-password email was sent')
      : (isAr ? 'اتضاف للفريق بالدور ده' : 'Added to the team'));
    load();
  };

  const saveProfile = async (patch) => {
    const m = editing;
    setEditBusy(true);
    const res = await teamAction({ action: 'profile', uid: m.uid, ...patch });
    setEditBusy(false);
    if (!res.ok) { toast(errorText(res.error, isAr), 'error'); return; }
    audit('TEAM_PROFILE', m.uid, { from: { name: m.name, email: m.email }, to: patch });
    setEditing(null);
    toast(patch.email
      ? (isAr ? 'اتحفظت البيانات. الإيميل الجديد هيشتغل من أول دخول' : 'Saved. The new email works from the next sign-in')
      : (isAr ? 'اتحفظ الاسم' : 'Name saved'));
    load();
  };

  if (loadError === 'not-configured' || loadError === 'no-api') return <NotConfigured isAr={isAr} noApi={loadError === 'no-api'} />;

  const roles = accessConfig?.roles || [];
  const teams = accessConfig?.teams || [];

  return (
    <div className="tm-wrap">
      {/* 3 Sub-tabs navigation */}
      <nav className="tm-subnav" aria-label={isAr ? 'أقسام إدارة الفريق' : 'Team management tabs'}>
        <button
          type="button"
          className={`tm-subtab ${subTab === 'members' ? 'is-active' : ''}`}
          onClick={() => setSubTab('members')}
        >
          <Users size={16} />
          <span>{isAr ? 'الأعضاء والموظفون' : 'Members'}</span>
          {members && <span style={{ opacity: 0.7, fontSize: 'var(--crm-text-xs)' }}>({members.length})</span>}
        </button>
        <button
          type="button"
          className={`tm-subtab ${subTab === 'roles' ? 'is-active' : ''}`}
          onClick={() => setSubTab('roles')}
        >
          <ShieldCheck size={16} />
          <span>{isAr ? 'الأدوار والصلاحيات' : 'Roles & Permissions'}</span>
          <span style={{ opacity: 0.7, fontSize: 'var(--crm-text-xs)' }}>({roles.length})</span>
        </button>
        <button
          type="button"
          className={`tm-subtab ${subTab === 'teams' ? 'is-active' : ''}`}
          onClick={() => setSubTab('teams')}
        >
          <Building size={16} />
          <span>{isAr ? 'فرق المبيعات والتوزيع' : 'Sales Desks'}</span>
          <span style={{ opacity: 0.7, fontSize: 'var(--crm-text-xs)' }}>({teams.length})</span>
        </button>
      </nav>

      {/* Tab 1: Members */}
      {subTab === 'members' && (
        <>
          <div className="tm-card tm-head">
            <div>
              <h3>{isAr ? 'فريق العمل والموظفون' : 'Staff Members'}</h3>
              <p>{isAr ? 'أضف الموظفين، حدد دور كل موظف وفريقه المسؤول عنه، أو أوقف الحسابات.' : 'Manage staff accounts, assign roles and teams.'}</p>
            </div>
            <div className="tm-head-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={resync}
                disabled={syncing}
                aria-label={isAr ? 'تحديث ومزامنة الفريق' : 'Refresh & resync team'}
                title={isAr ? 'مزامنة وتحديث فوري للحسابات' : 'Resync accounts'}
              >
                <RefreshCw size={16} style={{ opacity: syncing ? 0.4 : 1 }} />
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={signOutAll}
                disabled={!members || signingOutAll || !members.some((m) => m.uid !== me && !m.disabled)}
                title={isAr ? 'كل الموظفين (غيرك) يخرجوا ويدخلوا بياناتهم تاني' : 'Everyone except you signs in again'}
              >
                <LogOut size={16} /> {signingOutAll ? (isAr ? 'جاري…' : 'Working…') : (isAr ? 'خروج الكل' : 'Sign out all')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setAdding(true)} disabled={members === undefined || members === null}>
                <UserPlus size={16} /> {isAr ? 'إضافة موظف' : 'Add member'}
              </button>
            </div>
          </div>

          <div className="tm-card">
            {members === undefined && <p className="tm-muted">{isAr ? 'جاري التحميل…' : 'Loading…'}</p>}
            {members === null && (
              <p className="tm-error">{errorText(loadError, isAr)} <button type="button" className="btn btn-outline" onClick={load}>{isAr ? 'جرّب تاني' : 'Retry'}</button></p>
            )}
            {members && (
              <div className="tm-table-wrap">
                <table className="tm-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'العضو' : 'Member'}</th>
                      <th>{isAr ? 'الدور' : 'Role'}</th>
                      <th>{isAr ? 'فريق المبيعات' : 'Desk / Team'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                      <th>{isAr ? 'آخر نشاط' : 'Last active'}</th>
                      <th>{isAr ? 'إجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => {
                      const self = m.uid === me;
                      const busy = busyUid === m.uid;
                      // on: has signed in · ready: set a password from the email but never signed in · pending: link not used
                      const status = m.disabled ? 'off' : m.lastLoginAt ? 'on' : m.activatedAt ? 'ready' : 'pending';

                      return (
                        <tr key={m.uid} className={m.disabled ? 'is-off' : ''}>
                          <td data-label={isAr ? 'العضو' : 'Member'}>
                            <div className="tm-name">{m.name || '—'} {self && <span className="tm-you">{isAr ? '(أنت)' : '(you)'}</span>}</div>
                            <div className="tm-email" dir="ltr">{m.email}</div>
                          </td>
                          <td data-label={isAr ? 'الدور' : 'Role'}>
                            <select
                              value={m.role || ''}
                              disabled={self || busy}
                              title={self ? (isAr ? 'مينفعش تغيّر دورك بنفسك' : "You can't change your own role") : undefined}
                              onChange={(e) => act(m, 'role', { role: e.target.value, desk: m.desk })}
                              aria-label={isAr ? `دور ${m.email}` : `Role of ${m.email}`}
                            >
                              {roles.map((r) => (
                                <option key={r.id} value={r.id}>{r.icon} {isAr ? r.name_ar : r.name_en}</option>
                              ))}
                            </select>
                          </td>
                          <td data-label={isAr ? 'فريق المبيعات' : 'Desk / Team'}>
                            <select
                              value={m.desk || ''}
                              disabled={self || busy}
                              onChange={(e) => act(m, 'role', { role: m.role, desk: e.target.value })}
                              aria-label={isAr ? `فريق ${m.email}` : `Team of ${m.email}`}
                            >
                              <option value="">{isAr ? 'بدون فريق (عام)' : 'General / None'}</option>
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>{isAr ? t.name_ar : t.name_en}</option>
                              ))}
                            </select>
                          </td>
                          <td data-label={isAr ? 'الحالة' : 'Status'}>
                            <span
                              className={`tm-status tm-status-${status}`}
                              title={{
                                ready: isAr ? 'عمل باسورد من الإيميل، لكن لسه ما سجّلش دخول على الـ CRM' : 'Set a password from the email but has not signed in yet',
                                pending: isAr ? 'لسه ما فتحش لينك الباسورد — ابعته تاني من زرار المفتاح' : 'Has not used the password link yet — resend it with the key button'
                              }[status]}
                            >
                              {{ on: isAr ? 'نشط' : 'Active', off: isAr ? 'موقوف' : 'Disabled', ready: isAr ? 'فعّل — لم يدخل بعد' : 'Activated — not signed in', pending: isAr ? 'لم يفعّل بعد' : 'Not activated' }[status]}
                            </span>
                          </td>
                          <td data-label={isAr ? 'آخر نشاط' : 'Last active'}>{fmtDate(m.lastLoginAt, isAr)}</td>
                          <td data-label={isAr ? 'إجراءات' : 'Actions'}>
                            <div className="tm-actions">
                              <button type="button" className="tm-icon-btn" onClick={() => setEditing(m)} disabled={busy} title={isAr ? 'تعديل الاسم والإيميل' : 'Edit name and email'} aria-label={isAr ? `تعديل ${m.name || m.email}` : `Edit ${m.email}`}>
                                <Pencil size={16} />
                              </button>
                              <button type="button" className="tm-icon-btn" onClick={() => sendPasswordLink(m)} disabled={busy || m.disabled} title={isAr ? 'إرسال لينك تعيين الباسورد' : 'Send password link'}>
                                <KeyRound size={16} />
                              </button>
                              {!self && !m.disabled && (
                                <button type="button" className="tm-icon-btn" onClick={() => act(m, 'signout')} disabled={busy} title={isAr ? 'تسجيل خروج إجباري (يدخل بياناته تاني)' : 'Sign out everywhere'} aria-label={isAr ? `تسجيل خروج ${m.email}` : `Sign out ${m.email}`}>
                                  <LogOut size={16} />
                                </button>
                              )}
                              {!self && m.disabled && (
                                <button type="button" className="tm-icon-btn" onClick={() => setLeaving({ member: m, action: 'handover' })} disabled={busy} title={isAr ? 'نقل عملاءه' : 'Move clients'} aria-label={isAr ? `نقل عملاء ${m.name || m.email}` : `Move clients of ${m.email}`}><ArrowLeftRight size={16} /></button>
                              )}
                              {!self && (m.disabled ? (
                                <button type="button" className="tm-icon-btn" onClick={() => act(m, 'enable')} disabled={busy} title={isAr ? 'تفعيل' : 'Enable'}><UserCheck size={16} /></button>
                              ) : (
                                <button type="button" className="tm-icon-btn" onClick={() => setLeaving({ member: m, action: 'disable' })} disabled={busy} title={isAr ? 'إيقاف' : 'Disable'}><UserX size={16} /></button>
                              ))}
                              {!self && (
                                <button type="button" className="tm-icon-btn tm-danger" onClick={() => setLeaving({ member: m, action: 'remove' })} disabled={busy} title={isAr ? 'شيل من الفريق' : 'Remove from team'}><Trash2 size={16} /></button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {members.length === 0 && (
                      <tr><td colSpan={6} className="tm-muted">{isAr ? 'مفيش أعضاء لسه.' : 'No members yet.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Tab 2: Roles */}
      {subTab === 'roles' && (
        <RolesTab
          accessConfig={accessConfig}
          members={members || []}
          isAr={isAr}
          triggerToast={toast}
        />
      )}

      {/* Tab 3: Teams */}
      {subTab === 'teams' && (
        <TeamsTab
          accessConfig={accessConfig}
          members={members || []}
          leads={leads}
          isAr={isAr}
          triggerToast={toast}
        />
      )}

      {editing && (
        <EditMemberModal isAr={isAr} member={editing} self={editing.uid === me} busy={editBusy} onClose={() => setEditing(null)} onSubmit={saveProfile} />
      )}

      {leaving && (
        <LeaveModal
          isAr={isAr}
          member={leaving.member}
          action={leaving.action}
          openCount={leads.filter((l) => l.ownerUid === leaving.member.uid && !l.isArchived && !['closed', 'lost'].includes(l.status)).length}
          colleagues={(members || []).filter((x) => x.uid !== leaving.member.uid && !x.disabled)}
          busy={leaveBusy}
          onClose={() => setLeaving(null)}
          onSubmit={leave}
        />
      )}

      {adding && (
        <AddMemberModal
          isAr={isAr}
          roles={roles}
          teams={teams}
          busy={addBusy}
          onClose={() => setAdding(false)}
          onSubmit={add}
        />
      )}
    </div>
  );
}
