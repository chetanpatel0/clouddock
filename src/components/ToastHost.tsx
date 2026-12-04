import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '../store';

export function ToastHost() {
	const toasts = useApp((state) => state.toasts);
	const dismiss = useApp((state) => state.dismissToast);
	if (toasts.length === 0) return null;
	return (
		<div className="toast-host">
			{toasts.map((toast) => (
				<div key={toast.id} className={`toast ${toast.type}`}>
					<span className="toast-icon">
						{toast.type === 'success' ? (
							<CheckCircle2 size={16} />
						) : toast.type === 'error' ? (
							<AlertCircle size={16} />
						) : (
							<Info size={16} />
						)}
					</span>
					<span className="toast-message">{toast.message}</span>
					<button className="toast-close" onClick={() => dismiss(toast.id)} aria-label="Dismiss">
						<X size={13} />
					</button>
				</div>
			))}
		</div>
	);
}
