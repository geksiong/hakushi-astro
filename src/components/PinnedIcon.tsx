import { Pin } from 'lucide-react';

/** Marks a pinned article in listings, before its title. Renders nothing for others. */
export default function PinnedIcon({ pinned }: { pinned?: boolean }) {
	if (!pinned) return null;
	return (
		<span role="img" aria-label="Pinned" title="Pinned" data-pinned className="mr-1.5 inline-block align-[-0.1em] text-[var(--primary)]">
			<Pin aria-hidden="true" className="w-[0.9em] h-[0.9em]" />
		</span>
	);
}
