import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

/**
 * PageSpeed Insights API Integration
 * 
 * Calls Google PageSpeed Insights API for both mobile and desktop strategies.
 * Extracts Lighthouse scores and Core Web Vitals.
 */

interface PageSpeedResult {
    strategy: 'mobile' | 'desktop';
    performanceScore: number;
    accessibilityScore: number;
    bestPracticesScore: number;
    seoScore: number;
    lcpMs: number | null;
    cls: number | null;
    inpMs: number | null;
    rawJson: any;
}

export async function runPageSpeedAudit(
    url: string,
    auditId: string,
    supabase: any
): Promise<void> {
    const apiKey = Deno.env.get('GOOGLE_PAGESPEED_API_KEY');

    if (!apiKey) {
        throw new Error('GOOGLE_PAGESPEED_API_KEY not configured');
    }

    const strategies: Array<'mobile' | 'desktop'> = ['mobile', 'desktop'];

    for (const strategy of strategies) {
        try {
            console.log(`Running PageSpeed audit for ${url} (${strategy})...`);

            // Call PageSpeed Insights API
            const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?` +
                `url=${encodeURIComponent(url)}&strategy=${strategy}&key=${apiKey}` +
                `&category=PERFORMANCE&category=ACCESSIBILITY&category=BEST_PRACTICES&category=SEO`;

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 30000); // 30s timeout

            const response = await fetch(psiUrl, { signal: controller.signal });
            clearTimeout(timeout);

            if (!response.ok) {
                throw new Error(`PageSpeed API returned ${response.status}`);
            }

            const data = await response.json();

            // Extract Lighthouse scores
            const lighthouse = data.lighthouseResult?.categories;
            const audits = data.lighthouseResult?.audits;

            const result: PageSpeedResult = {
                strategy,
                performanceScore: Math.round((lighthouse?.performance?.score || 0) * 100),
                accessibilityScore: Math.round((lighthouse?.accessibility?.score || 0) * 100),
                bestPracticesScore: Math.round((lighthouse?.['best-practices']?.score || 0) * 100),
                seoScore: Math.round((lighthouse?.seo?.score || 0) * 100),

                // Core Web Vitals from Lighthouse audits
                lcpMs: audits?.['largest-contentful-paint']?.numericValue || null,
                cls: audits?.['cumulative-layout-shift']?.numericValue || null,
                inpMs: audits?.['interaction-to-next-paint']?.numericValue ||
                    audits?.['total-blocking-time']?.numericValue || null, // Fallback to TBT

                rawJson: data
            };

            // Store in database
            const { error } = await supabase
                .from('audit_pagespeed')
                .insert({
                    audit_id: auditId,
                    strategy: result.strategy,
                    performance_score: result.performanceScore,
                    accessibility_score: result.accessibilityScore,
                    best_practices_score: result.bestPracticesScore,
                    seo_score: result.seoScore,
                    lcp_ms: result.lcpMs,
                    cls: result.cls,
                    inp_ms: result.inpMs,
                    raw_json: result.rawJson
                });

            if (error) {
                console.error(`Failed to store ${strategy} PageSpeed data:`, error);
                throw error;
            }

            console.log(`✓ Stored ${strategy} PageSpeed data`);

            // Small delay between API calls
            if (strategy === 'mobile') {
                await new Promise(resolve => setTimeout(resolve, 2000));
            }

        } catch (error) {
            console.error(`PageSpeed audit failed for ${strategy}:`, error);
            // Don't throw - allow the other strategy to complete
        }
    }
}
