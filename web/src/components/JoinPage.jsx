import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { UsersIcon, PencilIcon, LockIcon, AlertIcon } from './Icons.jsx';

/** Landing page for LAN guests opening a share link (#/s/<token>). */
export default function JoinPage() {
  const tr = useStore(s => s.tr);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem('csleaf.userName') || ''; } catch { return ''; } });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const m = location.hash.match(/^#\/s\/([A-Za-z0-9_-]+)$/);
    if (!m) { setError(tr('链接格式不正确', 'This link is malformed')); return; }
    api.shareInfo(m[1])
      .then((data) => { setInfo(data); useStore.setState({ joinInfo: { token: m[1], info: data } }); })
      .catch((e) => setError(e.status === 404 || e.status === 403 ? tr('链接无效，或协作已经结束', 'This link is invalid or sharing has ended') : tr('无法连接到主机，请确认对方已开启协作且在同一局域网', 'Cannot reach the host — make sure sharing is on and you are on the same network')));
  }, []);

  const enter = async () => {
    setBusy(true);
    useStore.setState((s) => ({ joinInfo: { ...s.joinInfo, name: name.trim() || '访客' } }));
    try { localStorage.setItem('csleaf.userName', name.trim() || '访客'); } catch { /* ignore */ }
    try { await useStore.getState().enterShared(); }
    catch (e) { setError(tr('进入失败：', 'Could not join: ') + e.message); setBusy(false); }
  };

  if (error) return <Center><div className="join-ico bad"><AlertIcon width={26} height={26} /></div><div className="join-title">{error}</div></Center>;

  if (!info) return <Center><div className="pulse">…</div></Center>;

  const editable = info.mode !== 'view';
  return (
    <Center>
      <div className="join-ico" style={{ background: 'linear-gradient(135deg,#34d399,#059669)' }}><UsersIcon width={26} height={26} /></div>
      <div className="join-kicker">CSleaf · {tr('协作邀请', 'Collaboration invite')}</div>
      <div className="join-title">{info.name}</div>
      <div className={`badge ${editable ? 'green' : 'yellow'}`}>
        {editable ? <PencilIcon width={11} height={11} /> : <LockIcon width={11} height={11} />}
        {editable ? tr('你可以编辑这篇论文', 'You can edit this paper') : tr('仅查看模式', 'View-only')}
      </div>
      <p className="join-desc">
        {tr('你将被连接到邀请者的电脑，实时看到彼此的光标与修改。文件保存在对方电脑上。',
            'You will connect to the host computer and see each other\u2019s cursors and edits live. Files stay on the host.')}
      </p>
      <label className="join-name">
        <span>{tr('你的名字', 'Your name')}</span>
        <input autoFocus value={name} maxLength={24} placeholder={tr('显示给同伴', 'Shown to others')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') enter(); }} />
      </label>
      <button className="btn primary big" disabled={busy} onClick={enter}>
        {editable ? tr('加入协作', 'Join and edit') : tr('加入查看', 'Join to view')}
      </button>
      <div className="join-foot">{tr('建议使用电脑上的 Chrome / Edge 浏览器', 'Best in a desktop Chrome / Edge browser')}</div>
    </Center>
  );
}

/** Shown to guests when the host stops sharing or deletes the project. */
export function EndedPage() {
  const tr = useStore(s => s.tr);
  return (
    <Center>
      <div className="join-ico bad"><AlertIcon width={26} height={26} /></div>
      <div className="join-title">{tr('协作已结束', 'The collaboration has ended')}</div>
      <p className="join-desc">{tr('主机已关闭共享或删除了该项目。你的修改已保存在对方电脑上。', 'The host stopped sharing or removed the project. Your edits were saved on the host.')}</p>
    </Center>
  );
}

function Center({ children }) {
  return <div className="join-page"><div className="join-card">{children}</div></div>;
}
