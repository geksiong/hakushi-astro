import type { ImageMetadata } from 'astro';

/** Content image imports provide metadata; public paths and remote URLs stay strings. */
export function mainImageSrc(image: string | ImageMetadata | undefined): string | undefined {
	return typeof image === 'string' ? image : image?.src;
}
