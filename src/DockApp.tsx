import { useEffect, useRef, useState } from 'react';
import { TransferDock } from './components/TransferDock';
import { useApp } from './store';
import { api } from './lib/api';

/**
 * Renderer for the small always-on-top window shown while the main window is
 * minimized or hidden in the notification area. It shares the transfer store
 * and the same dock component, so the expanded panel, progress ball and
 * pause/cancel actions stay identical.
 */
export function DockApp() {
	const settings = useApp((state) => state.settings);
	const loadSettings = useApp((state) => state.loadSettings);
	const loadTransfers = useApp((state) => state.loadTransfers);
	const loadMountActivity = useApp((state) => state.loadMountActivity);
	const applyTransfer = useApp((state) => state.applyTransfer);
	const setMountActivity = useApp((state) => state.setMountActivity);
	const [hasContent, setHasContent] = useState(false);
	const inner = useRef<HTMLDivElement>(null);

	useEffect(() => {
		document.body.classList.add('dock-window');
		void loadSettings();
		void loadTransfers();
		void loadMountActivity();
		const offs = [
			api.events.onTransfer(applyTransfer),
			api.events.onMountActivity(setMountActivity),
			api.events.onSettings((next) => useApp.setState({ settings: next }))
		];
		return () => {
			document.body.classList.remove('dock-window');
			offs.forEach((off) => off());
		};
	}, []);

	// The dock keeps finished jobs visible for eight seconds; tick so they expire.
	useEffect(() => {
		const timer = window.setInterval(() => {
			useApp.setState((state) => ({ transfers: [...state.transfers] }));
		}, 1000);
		return () => window.clearInterval(timer);
	}, []);

	useEffect(() => {
		void api.dock.visible(hasContent);
	}, [hasContent]);

	useEffect(() => {
		const node = inner.current;
		if (!node) return;
		const resize = () => {
			const rect = node.getBoundingClientRect();
			if (rect.width < 1 || rect.height < 1) return;
			void api.dock.resize(Math.ceil(rect.width) + 40, Math.ceil(rect.height) + 40);
		};
		const observer = new ResizeObserver(resize);
		observer.observe(node);
		resize();
		return () => observer.disconnect();
	}, [hasContent]);

	return (
		<div className="dock-window-root">
			<div className="dock-window-inner" ref={inner}>
				{settings ? (
					<TransferDock detached onContentVisible={setHasContent} />
				) : null}
			</div>
		</div>
	);
}
