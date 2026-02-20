/**
 * HTML Crawler & SEO Extraction
 * 
 * Fetches website HTML and extracts SEO metadata, heading structure,
 * image alt analysis, and structured data.
 */

interface CrawlResult {
    url: string;
    title: string | null;
    metaDescription: string | null;
    canonical: string | null;
    robotsMeta: string | null;
    h1Tags: string[];
    imagesMissingAltCount: number;
    internalLinksCount: number;
    externalLinksCount: number;
    hasSchema: boolean;
    schemaTypes: string[];
    isHttps: boolean;
}

export async function crawlWebsite(
    url: string,
    auditId: string,
    supabase: any
): Promise<CrawlResult | null> {
    try {
        console.log(`Crawling ${url}...`);

        // Fetch HTML
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000); // 10s timeout

        const response = await fetch(url, {
            signal: controller.signal,
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; LeadSpotter-Audit/1.0)',
            },
            redirect: 'follow'
        });

        clearTimeout(timeout);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const html = await response.text();
        const finalUrl = response.url; // After redirects

        // Extract SEO metadata
        const result: CrawlResult = {
            url: finalUrl,
            title: extractTag(html, /<title[^>]*>([^<]+)<\/title>/i),
            metaDescription: extractMetaContent(html, 'description'),
            canonical: extractLinkHref(html, 'canonical'),
            robotsMeta: extractMetaContent(html, 'robots'),
            h1Tags: extractH1Tags(html),
            imagesMissingAltCount: countImagesWithoutAlt(html),
            internalLinksCount: countLinks(html, finalUrl, 'internal'),
            externalLinksCount: countLinks(html, finalUrl, 'external'),
            hasSchema: hasStructuredData(html),
            schemaTypes: extractSchemaTypes(html),
            isHttps: finalUrl.startsWith('https://'),
        };

        // Store in database
        const { error } = await supabase
            .from('audit_onpage')
            .insert({
                audit_id: auditId,
                url: result.url,
                title: result.title,
                meta_description: result.metaDescription,
                canonical: result.canonical,
                robots_meta: result.robotsMeta,
                h1_tags: result.h1Tags,
                images_missing_alt_count: result.imagesMissingAltCount,
                internal_links_count: result.internalLinksCount,
                external_links_count: result.externalLinksCount,
                has_schema: result.hasSchema,
                schema_types: result.schemaTypes,
                is_https: result.isHttps,
            });

        if (error) {
            console.error('Failed to store crawl data:', error);
            throw error;
        }

        console.log('✓ Stored on-page SEO data');
        return result;

    } catch (error) {
        console.error('Crawl failed:', error);
        return null;
    }
}

// Helper functions

function extractTag(html: string, regex: RegExp): string | null {
    const match = html.match(regex);
    return match ? match[1].trim() : null;
}

function extractMetaContent(html: string, name: string): string | null {
    const regex = new RegExp(`<meta[^>]*name=["']${name}["'][^>]*content=["']([^"']+)["']`, 'i');
    const match = html.match(regex);
    if (match) return match[1].trim();

    // Try property attribute (for Open Graph)
    const propertyRegex = new RegExp(`<meta[^>]*property=["']${name}["'][^>]*content=["']([^"']+)["']`, 'i');
    const propertyMatch = html.match(propertyRegex);
    return propertyMatch ? propertyMatch[1].trim() : null;
}

function extractLinkHref(html: string, rel: string): string | null {
    const regex = new RegExp(`<link[^>]*rel=["']${rel}["'][^>]*href=["']([^"']+)["']`, 'i');
    const match = html.match(regex);
    return match ? match[1].trim() : null;
}

function extractH1Tags(html: string): string[] {
    const regex = /<h1[^>]*>([^<]+)<\/h1>/gi;
    const matches: string[] = [];
    let match;

    while ((match = regex.exec(html)) !== null) {
        matches.push(match[1].trim());
    }

    return matches;
}

function countImagesWithoutAlt(html: string): number {
    const imgRegex = /<img[^>]*>/gi;
    const images = html.match(imgRegex) || [];

    let missingAlt = 0;
    for (const img of images) {
        if (!img.includes('alt=') || /alt=["']\s*["']/.test(img)) {
            missingAlt++;
        }
    }

    return missingAlt;
}

function countLinks(html: string, baseUrl: string, type: 'internal' | 'external'): number {
    const linkRegex = /<a[^>]*href=["']([^"']+)["']/gi;
    const matches = html.match(linkRegex) || [];

    const baseDomain = extractDomain(baseUrl);
    let count = 0;

    for (const link of matches) {
        const hrefMatch = link.match(/href=["']([^"']+)["']/i);
        if (!hrefMatch) continue;

        const href = hrefMatch[1];

        // Skip anchors, mailto, tel, javascript
        if (href.startsWith('#') || href.startsWith('mailto:') ||
            href.startsWith('tel:') || href.startsWith('javascript:')) {
            continue;
        }

        const isInternal = href.startsWith('/') ||
            href.includes(baseDomain) ||
            (!href.startsWith('http://') && !href.startsWith('https://'));

        if ((type === 'internal' && isInternal) || (type === 'external' && !isInternal)) {
            count++;
        }
    }

    return count;
}

function extractDomain(url: string): string {
    try {
        const urlObj = new URL(url);
        return urlObj.hostname;
    } catch {
        return '';
    }
}

function hasStructuredData(html: string): boolean {
    return html.includes('application/ld+json');
}

function extractSchemaTypes(html: string): string[] {
    const schemaRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([^<]+)<\/script>/gi;
    const types: Set<string> = new Set();
    let match;

    while ((match = schemaRegex.exec(html)) !== null) {
        try {
            const jsonData = JSON.parse(match[1]);

            // Handle @type field
            if (jsonData['@type']) {
                if (Array.isArray(jsonData['@type'])) {
                    jsonData['@type'].forEach((t: string) => types.add(t));
                } else {
                    types.add(jsonData['@type']);
                }
            }

            // Handle @graph (multiple schemas)
            if (jsonData['@graph']) {
                jsonData['@graph'].forEach((item: any) => {
                    if (item['@type']) {
                        if (Array.isArray(item['@type'])) {
                            item['@type'].forEach((t: string) => types.add(t));
                        } else {
                            types.add(item['@type']);
                        }
                    }
                });
            }
        } catch (e) {
            // Invalid JSON, skip
        }
    }

    return Array.from(types);
}
