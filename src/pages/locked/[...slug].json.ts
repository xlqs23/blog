import type { APIRoute } from 'astro';
import { visiblePosts } from '../../lib/posts';
import { validateEnvelope } from '../../lib/encrypted-post.mjs';

// Keep the large encrypted attachment bundle out of the article's initial HTML.
export async function getStaticPaths() {
  return (await visiblePosts())
    .filter(({ data }) => data.encrypted)
    .map(({ id, data }) => ({ params: { slug: id }, props: { encryption: data.encryption } }));
}

export const GET: APIRoute = ({ props }) => Response.json(validateEnvelope(props.encryption));
