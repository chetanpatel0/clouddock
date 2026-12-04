import { useEffect, useState } from 'react';
import { KeyRound, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { SecurityProgress, SecurityStatus } from '@shared/types';
import { api, errorMessage } from '../lib/api';

/**
 * Full-window gate shown before the real profile is decrypted. The password
 * never leaves the main process; this screen only receives progress updates.
 */
export function LockScreen({
	status,
	onStatus
}: {
	status: SecurityStatus;
	onStatus: (status: SecurityStatus) => void;
}) {
	const [password, setPassword] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [progress, setProgress] = useState<SecurityProgress | null>(null);
	const [confirmWipe, setConfirmWipe] = useState(false);
	const [wipeBusy, setWipeBusy] = useState(false);

	useEffect(() => {
		const off = api.events.onSecurityProgress((next) => setProgress(next));
		return () => off();
	}, []);

	const unlock = async () => {
		if (!password || busy) return;
		setBusy(true);
		setError('');
		try {
			const next = await api.security.unlock(password);
			setPassword('');
			onStatus(next);
		} catch (unlockError) {
			setError(errorMessage(unlockError));
			setBusy(false);
		}
	};

	const wipe = async () => {
		setWipeBusy(true);
		setError('');
		try {
			await api.security.forgotPassword();
		} catch (wipeError) {
			setError(errorMessage(wipeError));
			setWipeBusy(false);
		}
	};

	return (
		<div className="lock-screen">
			<div className="lock-card">
				<div className="lock-emblem">
					<ShieldCheck size={30} />
				</div>
				<div className="lock-copy">
					<span className="lock-eyebrow">CloudDock is locked</span>
					<h1>Unlock your cloud workspace</h1>
					<p>
						Settings, cloud logins, indexes, thumbnails and browser sessions are encrypted on this
						PC. Enter your master password to decrypt them.
					</p>
				</div>

				<form
					className="lock-form"
					onSubmit={(event) => {
						event.preventDefault();
						void unlock();
					}}
				>
					<label className="lock-field">
						<span>Master password</span>
						<div className="lock-input">
							<KeyRound size={16} />
							<input
								type="password"
								value={password}
								onChange={(event) => setPassword(event.target.value)}
								placeholder="Enter your password"
								autoFocus
								autoComplete="current-password"
								disabled={busy || wipeBusy}
							/>
						</div>
					</label>
					<button className="btn primary lock-submit" type="submit" disabled={!password || busy || wipeBusy}>
						{busy ? <Loader2 size={16} className="spin" /> : <ShieldCheck size={16} />}
						{busy ? 'Decrypting…' : 'Unlock CloudDock'}
					</button>
				</form>

				{progress && (busy || progress.progress < 100) ? (
					<div className="lock-progress">
						<div className="lock-progress-track">
							<span style={{ width: `${Math.max(3, Math.min(100, progress.progress))}%` }} />
						</div>
						<span>{progress.message || 'Decrypting your data…'}</span>
					</div>
				) : null}

				{error ? (
					<div className="lock-error">
						<TriangleAlert size={15} />
						<span>{error}</span>
					</div>
				) : null}

				{confirmWipe ? (
					<div className="lock-wipe">
						<div className="lock-wipe-copy">
							<TriangleAlert size={16} />
							<div>
								<strong>Erase every CloudDock trace?</strong>
								<span>
									This deletes settings, cloud logins, indexes, thumbnails, browser sessions and cached
									files, then restarts with a clean profile. Files inside your cloud accounts are not
									deleted.
								</span>
							</div>
						</div>
						<div className="lock-wipe-actions">
							<button
								className="btn ghost small"
								onClick={() => setConfirmWipe(false)}
								disabled={wipeBusy}
							>
								Cancel
							</button>
							<button className="btn danger-soft small" onClick={() => void wipe()} disabled={wipeBusy}>
								{wipeBusy ? <Loader2 size={14} className="spin" /> : <TriangleAlert size={14} />}
								{wipeBusy ? 'Erasing…' : 'Erase everything and restart'}
							</button>
						</div>
					</div>
				) : (
					<button
						className="link-btn lock-forgot"
						onClick={() => setConfirmWipe(true)}
						disabled={busy}
					>
						Forgot your password?
					</button>
				)}

				<p className="lock-footnote">
					CloudDock cannot recover a lost master password. The wipe option is the only reset.
				</p>
			</div>
		</div>
	);
}
