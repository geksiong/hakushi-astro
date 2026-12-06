import type { ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';

/** Content image imports provide metadata; public paths and remote URLs stay strings. */
export async function mainImageSrc(image: string | ImageMetadata | undefined): Promise<string | undefined> {
	if (!image || typeof image === 'string') return image;
	return (await getImage({ src: image })).src;
}
