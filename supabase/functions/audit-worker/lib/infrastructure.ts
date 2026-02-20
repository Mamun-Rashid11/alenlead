/**
 * Infrastructure Checks
 * 
 * Checks for robots.txt, sitemap.xml availability.
 * These checks are already partially handled in the crawler,
 * but this module provides explicit HEAD request validation.
 */

export async function checkInfrastructure(url: string): Promise<{
    hasRobotsTxt: boolean;
    hasSitemap: boolean;
}> {
    const domain = extractDomain(url);

    const hasRobotsTxt = await checkFileExists(`${domain}/robots.txt`);
    const hasSitemap = await checkFileExists(`${domain}/sitemap.xml`);

    return { hasRobotsTxt, hasSitemap };
}

async function checkFileExists(url: string): Promise<boolean> {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3000); // 3s timeout

        const response = await fetch(url, {
            method: 'HEAD',
            signal: controller.signal,
        });

        clearTimeout(timeout);
        return response.ok;
    } catch {
        return false;
    }
}

function extractDomain(url: string): string {
    try {
        const urlObj = new URL(url);
        return `${urlObj.protocol}//${urlObj.hostname}`;
    } catch {
        return url;
    }
}

/**
 * Update on-page record with infrastructure flags
 */
export async function updateInfrastructure(
    auditId: string,
    hasRobotsTxt: boolean,
    hasSitemap: boolean,
    supabase: any
): Promise<void> {
    const { error } = await supabase
        .from('audit_onpage')
        .update({
            has_robots_txt: hasRobotsTxt,
            has_sitemap: hasSitemap,
        })
        .eq('audit_id', auditId);

    if (error) {
        console.error('Failed to update infrastructure flags:', error);
    } else {
        console.log(`✓ Infrastructure check: robots=${hasRobotsTxt}, sitemap=${hasSitemap}`);
    }
}
