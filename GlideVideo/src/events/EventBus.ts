// src/events/EventBus.ts

export type MvcEvents = {
	"controller:init-requested": void;
	"video:active-changed": HTMLVideoElement | null;
	"video:transform-need-update": void;
	"video:rate-changed": { rate: number };
	"video:play-state-changed": { playing: boolean };
	"settings:changed": { key: string; val: any };
	"ui:toast": { message: string };
	"ui:gesture-overlay": { text: string; subText?: string } | null; // null for hide
	"control:visibility-requested": { visible: boolean; force?: boolean };
	"video:play-pause-requested": void;
	"gesture:cancel-speed-boost": void;
	"video:skip-requested": { dir: number; customSeconds?: number };
	"video:rate-change-requested": { rate: number; saveToSettings?: boolean };
	"video:double-tap-skipped": {
		side: "left" | "right";
		x: number;
		y: number;
		seconds: number;
	};
	"ui:volume-changed": { volume: number };
	"ui:brightness-changed": { brightness: number };
	"video:time-update": { currentTime: number; duration: number; buffered: number };
	"video:seek-requested": { time: number };
};

export class EventBus {
	private listeners: {
		[K in keyof MvcEvents]?: Array<(payload: MvcEvents[K]) => void>;
	} = {};

	public emit<K extends keyof MvcEvents>(
		event: K,
		payload: MvcEvents[K],
	): void {
		const callbacks = this.listeners[event];
		if (callbacks) {
			// Snapshot so unsubscribing or adding listeners during dispatch
			// never shifts indices or skips callbacks.
			const snapshot = callbacks.slice();
			for (let i = 0; i < snapshot.length; i++) {
				try {
					snapshot[i](payload);
				} catch (e) {
					console.error(
						`[GlideVideo] EventBus subscriber error on "${String(event)}":`,
						e,
					);
				}
			}
		}
	}

	public on<K extends keyof MvcEvents>(
		event: K,
		cb: (payload: MvcEvents[K]) => void,
	): () => void {
		const listeners = (this.listeners[event] ?? []) as Array<
			(payload: MvcEvents[K]) => void
		>;
		(this.listeners as Record<K, typeof listeners>)[event] = listeners;
		listeners.push(cb);
		return () => {
			const arr = this.listeners[event];
			if (arr) {
				const idx = arr.indexOf(cb);
				if (idx !== -1) {
					arr.splice(idx, 1);
				}
			}
		};
	}
}
