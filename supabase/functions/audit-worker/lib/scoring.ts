/**
 * Lead Scoring Algorithm
 * 
 * Computes opportunity score based on audit data.
 * Lower scores indicate higher opportunity (poor website = more room for improvement).
 */

export async function computeLeadScore(
    auditId: string,
    leadId: string,
    supabase: any
): Promise<void> {
    try {
        console.log(`Computing score for audit ${auditId}...`);

        // Fetch PageSpeed data (mobile strategy)
        const { data: pagespeed } = await supabase
            .from('audit_pagespeed')
            .select('*')
            .eq('audit_id', auditId)
            .eq('strategy', 'mobile')
            .single();

        // Fetch on-page data
        const { data: onpage } = await supabase
            .from('audit_onpage')
            .select('*')
            .eq('audit_id', auditId)
            .single();

        if (!pagespeed || !onpage) {
            throw new Error('Missing audit data for scoring');
        }

        // Scoring formula
        let finalScore = 0;

        // 1. Performance Score (Mobile) - 40% weight
        const performanceScore = pagespeed.performance_score || 0;
        finalScore += performanceScore * 0.40;

        // 2. SEO Score - 30% weight
        const seoScore = pagespeed.seo_score || 0;
        finalScore += seoScore * 0.30;

        // 3. Schema Presence - 10% weight
        const schemaBonus = onpage.has_schema ? 10 : 0;
        finalScore += schemaBonus;

        // 4. Alt Text Quality - 10% weight
        // Penalize missing alt tags (assume max 20 images, score inversely)
        const missingAlt = onpage.images_missing_alt_count || 0;
        const altScore = Math.max(0, 10 - (missingAlt * 0.5)); // -0.5 per missing alt
        finalScore += altScore;

        // 5. HTTPS Bonus - 10% weight
        const httpsBonus = onpage.is_https ? 10 : 0;
        finalScore += httpsBonus;

        // Clamp to 0-100
        finalScore = Math.round(Math.max(0, Math.min(100, finalScore)));

        // Determine opportunity level
        // LOW score = HIGH opportunity (needs improvement)
        // HIGH score = LOW opportunity (already good)
        let opportunityLevel: 'high' | 'medium' | 'low';

        if (finalScore < 50) {
            opportunityLevel = 'high';
        } else if (finalScore <= 75) {
            opportunityLevel = 'medium';
        } else {
            opportunityLevel = 'low';
        }

        // Upsert into lead_scores
        const { error } = await supabase
            .from('lead_scores')
            .upsert({
                lead_id: leadId,
                last_audit_id: auditId,
                score: finalScore,
                opportunity_level: opportunityLevel,
                updated_at: new Date().toISOString(),
            }, {
                onConflict: 'lead_id'
            });

        if (error) {
            console.error('Failed to store lead score:', error);
            throw error;
        }

        console.log(`✓ Computed score: ${finalScore} (${opportunityLevel} opportunity)`);

    } catch (error) {
        console.error('Score computation failed:', error);
        throw error;
    }
}
