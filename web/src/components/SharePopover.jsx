import React, { useEffect, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useStore } from '../lib/store';
import { setUserName } from '../lib/live.js';
import { UsersIcon, CopyIcon, CheckIcon, RotateIcon, LinkIcon, WifiIcon } from './Icons.jsx';
import HelpButton from './HelpButton.jsx';

/** Owner's sharing panel: turn LAN collaboration on/off, copy the link, show the QR code and who is online. */
export default function SharePopover({ onClose }) {
  const tr = useStore(s => s.tr);
  const collab = useStore(s => s.collab);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem('csleaf.userName') || ''; } catch { return ''; } });
  const ref = React.useRef(null);

  useEffect(() => { useStore.getState().refreshShare(); }, []);
  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    const t0 = setTimeout(() => window.addEventListener('mousedown', onDown), 10);
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t0); window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, []);

  const share = collab.share;
  const active = !!(share && share.active);
  const lan = share?.urls?.lan || [];
  const primary = lan.find((l) => !l.virtual) || lan[0];
  const others = lan.filter((l) => l !== primary);
  let qr = '';
  if (primary) {
    try { const q = qrcode(0, 'M'); q.addData(primary.url); q.make(); qr = q.createDataURL(6, 8); } catch { /* too long */ }
  }

  const copy = async (text, key) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(''), 1600); }
    catch { useStore.getState().toast(tr('复制失败，请手动选择链接', 'Copy failed; select the link manually'), 'warn'); }
  };

  return (
    <div className="share-popover" ref={ref} onMouseDown={(e) => e.stopPropagation()}>
      <div className="share-head">
        <div className="share-title"><UsersIcon width={15} height={15} /> {tr('局域网协作', 'LAN collaboration')}</div>
        {active && <HelpButton context="collab" size={13} />}
        {!active && <button className="btn small" onClick={onClose}>{tr('关闭', 'Close')}</button>}
      </div>

      <label className="share-name">
        <span>{tr('我的名字', 'My name')}</span>
        <input value={name} maxLength={24} placeholder={tr('协作时显示给同伴', 'Shown to collaborators')}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setUserName(name.trim() || '作者')} />
      </label>

      {!active ? (
        <>
          <p className="share-desc">
            {tr('把链接发给同一局域网（同一路由器 / Wi-Fi）内的合作者，他们用浏览器打开即可与你实时共同编辑这篇论文：看到彼此的光标、同时编辑、共享编译结果。',
                'Send the link to co-authors on the same network; they open it in a browser and edit the paper with you in real time — shared cursors, simultaneous editing, shared compiles.')}
          </p>
          <div className="share-modes">
            <button className="share-mode-card" disabled={busy} onClick={async () => { setBusy(true); await useStore.getState().startShare('edit'); setBusy(false); }}>
              <b>{tr('可编辑', 'Can edit')}</b>
              <span>{tr('合作者可以修改文件、上传图片', 'Co-authors can edit files and upload images')}</span>
            </button>
            <button className="share-mode-card" disabled={busy} onClick={async () => { setBusy(true); await useStore.getState().startShare('view'); setBusy(false); }}>
              <b>{tr('仅查看', 'View only')}</b>
              <span>{tr('同伴只能阅读和查看 PDF，适合讨论与审阅', 'Read-only; good for discussion and review')}</span>
            </button>
          </div>
          <div className="share-note">
            <WifiIcon width={13} height={13} />
            {tr('开启后本机会开放一个局域网入口；若 Windows 弹出防火墙提示，请勾选「专用网络」并允许。不开启协作时，CSleaf 只在本机可访问。',
                'Opening sharing exposes a LAN entry point on this computer; allow Node.js on private networks if the firewall asks. Without sharing CSleaf stays local-only.')}
          </div>
        </>
      ) : (
        <>
          <div className="share-link-row">
            <LinkIcon width={13} height={13} />
            <input readOnly value={primary ? primary.url : ''} onFocus={(e) => e.target.select()} />
            <button className="icon-btn" title={tr('复制链接', 'Copy link')} onClick={() => copy(primary.url, 'primary')}>
              {copied === 'primary' ? <CheckIcon width={13} height={13} /> : <CopyIcon width={13} height={13} />}
            </button>
          </div>
          <div className="share-body">
            {qr && <img className="share-qr" src={qr} alt="QR" />}
            <div className="share-side">
              <div className="seg-toggle">
                <button className={share.mode === 'edit' ? 'on' : ''} onClick={() => useStore.getState().setShareMode('edit')}>{tr('可编辑', 'Can edit')}</button>
                <button className={share.mode === 'view' ? 'on' : ''} onClick={() => useStore.getState().setShareMode('view')}>{tr('仅查看', 'View only')}</button>
              </div>
              <div className="share-users">
                <div className="share-sub">{tr('在线', 'Online')} · {collab.users.length}</div>
                {collab.users.length === 0 && <div className="share-empty">{tr('还没有人加入。扫码或把链接发给同伴。', 'Nobody here yet — scan the QR code or send the link.')}</div>}
                {collab.users.map((u) => (
                  <div key={u.id} className="share-user">
                    <span className="avatar" style={{ background: u.color }}>{u.name.slice(0, 1)}</span>
                    <span className="name">{u.name}{u.owner ? ` · ${tr('主机', 'host')}` : ''}</span>
                    <span className="file">{u.file || ''}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {others.length > 0 && (
            <div className="share-others">
              <div className="share-sub">{tr('其他网络地址', 'Other network addresses')}</div>
              {others.map((l) => (
                <div key={l.url} className="share-link-row small">
                  <input readOnly value={l.url} onFocus={(e) => e.target.select()} />
                  <span className="nic">{l.name}</span>
                  <button className="icon-btn" title={tr('复制', 'Copy')} onClick={() => copy(l.url, l.url)}>{copied === l.url ? <CheckIcon width={12} height={12} /> : <CopyIcon width={12} height={12} />}</button>
                </div>
              ))}
            </div>
          )}
          <div className="share-actions">
            <button className="btn small" onClick={async () => { await useStore.getState().resetShareLink(); }}><RotateIcon width={12} height={12} /> {tr('重置链接', 'Reset link')}</button>
            <button className="btn small danger" onClick={async () => { setBusy(true); await useStore.getState().stopShare(); setBusy(false); }}>{tr('关闭协作', 'Stop sharing')}</button>
          </div>
          <div className="share-note">{tr('修改会实时同步并在主机上保存；任何一方都可以编译，结果对所有人可见。',
            'Edits sync instantly and are saved on the host; anyone can compile and everyone sees the result.')}</div>
        </>
      )}
    </div>
  );
}
