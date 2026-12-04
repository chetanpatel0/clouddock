import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';

export function ProgressBar({
	value,
	indeterminate,
	className = ''
}: {
	value: number;
	indeterminate?: boolean;
	className?: string;
}) {
	return (
		<div className={`progress ${indeterminate ? 'indeterminate' : ''} ${className}`}>
			<div className="progress-fill" style={indeterminate ? undefined : { width: `${Math.min(100, Math.max(0, value))}%` }} />
		</div>
	);
}

export function Spinner({ size = 16 }: { size?: number }) {
	return <Loader2 size={size} className="spin" />;
}

export function Modal({
	open,
	onClose,
	title,
	subtitle,
	children,
	footer,
	width = 560
}: {
	open: boolean;
	onClose: () => void;
	title: string;
	subtitle?: string;
	children: ReactNode;
	footer?: ReactNode;
	width?: number;
}) {
	useEffect(() => {
		if (!open) return;
		const handler = (event: KeyboardEvent) => {
			if (event.key === 'Escape') onClose();
		};
		window.addEventListener('keydown', handler);
		const previous = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			window.removeEventListener('keydown', handler);
			document.body.style.overflow = previous;
		};
	}, [open, onClose]);

	if (!open) return null;
	return createPortal(
		<div
			className="modal-backdrop"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className="modal" style={{ width }} role="dialog" aria-modal="true">
				<div className="modal-head">
					<div>
						<h2>{title}</h2>
						{subtitle ? <p>{subtitle}</p> : null}
					</div>
					<button className="icon-btn" onClick={onClose} aria-label="Close">
						<X size={18} />
					</button>
				</div>
				<div className="modal-body">{children}</div>
				{footer ? <div className="modal-foot">{footer}</div> : null}
			</div>
		</div>,
		document.body
	);
}

export function ConfirmDialog({
	open,
	title,
	message,
	confirmLabel = 'Confirm',
	danger,
	busy,
	onConfirm,
	onCancel
}: {
	open: boolean;
	title: string;
	message: string;
	confirmLabel?: string;
	danger?: boolean;
	busy?: boolean;
	onConfirm: () => void;
	onCancel: () => void;
}) {
	return (
		<Modal
			open={open}
			onClose={onCancel}
			title={title}
			width={440}
			footer={
				<>
					<button className="btn ghost" onClick={onCancel} disabled={busy}>
						Cancel
					</button>
					<button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm} disabled={busy}>
						{busy ? <Spinner /> : null}
						{confirmLabel}
					</button>
				</>
			}
		>
			<p className="muted" style={{ lineHeight: 1.6 }}>
				{message}
			</p>
		</Modal>
	);
}

export function Toggle({
	checked,
	onChange,
	disabled
}: {
	checked: boolean;
	onChange: (value: boolean) => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			disabled={disabled}
			className={`switch ${checked ? 'on' : ''}`}
			onClick={() => onChange(!checked)}
		>
			<span />
		</button>
	);
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: string }) {
	return <span className={`badge ${tone}`}>{children}</span>;
}

export function EmptyState({
	icon,
	title,
	description,
	action
}: {
	icon: ReactNode;
	title: string;
	description: string;
	action?: ReactNode;
}) {
	return (
		<div className="empty-state">
			<div className="empty-icon">{icon}</div>
			<h3>{title}</h3>
			<p>{description}</p>
			{action ? <div className="empty-action">{action}</div> : null}
		</div>
	);
}
