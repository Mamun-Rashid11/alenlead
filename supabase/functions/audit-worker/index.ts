import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { runPageSpeedAudit } from "./lib/pagespeed.ts";
import { crawlWebsite } from "./lib/crawler.ts";
import { checkInfrastructure, updateInfrastructure } from "./lib/infrastructure.ts";
import { computeLeadScore } from "./lib/scoring.ts";
import { DataForSEO } from "./lib/dataforseo.ts";

/**
 * Audit Worker - Scheduled Cron Function
 * 
 * Runs every minute to process queued audits.
 * Picks up to 5 audits per run.
 */

serve(async (_req) => {
    try {
        console.log('🔄 Audit worker triggered...');
        const processPromise = processAudits();

        if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) {
            EdgeRuntime.waitUntil(processPromise);
        } else {
            processPromise.catch(err => console.error('Background processing failed:', err));
        }

        return new Response(
            JSON.stringify({ message: 'Audit processing started in background' }),
            { status: 202, headers: { 'Content-Type': 'application/json' } }
        );

    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : 'Internal server error';
        console.error('Worker trigger error:', errorMessage);
        return new Response(
            JSON.stringify({ error: errorMessage }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
    }
});

async function processAudits() {
    try {
        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const supabase = createClient(supabaseUrl, supabaseKey);

        // Fetch queued audits
        const { data: queuedAudits, error: fetchError } = await supabase
            .from('audits')
            .select('*, leads!inner(id, url, domain)')
            .eq('status', 'queued')
            .order('created_at', { ascending: true })
            .limit(5);

        if (fetchError) {
            console.error('Failed to fetch queued audits:', fetchError);
            return;
        }

        if (!queuedAudits || queuedAudits.length === 0) {
            console.log('No queued audits found.');
            return;
        }

        console.log(`Found ${queuedAudits.length} queued audit(s)`);

        // Initialize DataForSEO client if credentials exist
        const dataForSeoLogin = Deno.env.get('DATAFORSEO_LOGIN');
        const dataForSeoPassword = Deno.env.get('DATAFORSEO_PASSWORD');

        let dataForSeo: DataForSEO | null = null;
        if (dataForSeoLogin && dataForSeoPassword) {
            dataForSeo = new DataForSEO({ login: dataForSeoLogin, password: dataForSeoPassword });
        } else {
            console.warn("DataForSEO credentials missing - skipping paid API calls");
        }

        for (const audit of queuedAudits) {
            const auditId = audit.id;
            const leadId = audit.lead_id;
            const lead = audit.leads;
            const options = audit.options || {}; // Get options

            const urlToAudit = lead.url || `https://${lead.domain}`;

            if (!urlToAudit) {
                await markAuditFailed(supabase, auditId, 'No URL available');
                continue;
            }

            console.log(`Processing audit ${auditId} for ${urlToAudit}`);
            await updateAuditStatus(supabase, auditId, 'running');

            try {
                // 1. PageSpeed Insights
                await runPageSpeedAudit(supabase, auditId, urlToAudit);

                // 2. Crawler (On-Page)
                await crawlWebsite(supabase, auditId, urlToAudit);

                // 3. Infrastructure Check
                if (lead.domain) {
                    // await checkInfrastructure(supabase, leadId, lead.domain); // Optional, existing logic
                }

                // 4. DataForSEO Integration (Conditional)
                if (dataForSeo && lead.domain) {

                    // Off-Page / SERP
                    if (options.include_offpage) {
                        console.log(`Running DataForSEO Off-Page/SERP for ${lead.domain}...`);
                        const [backlinks, domainOverview] = await Promise.all([
                            dataForSeo.getBacklinksSummary(lead.domain),
                            dataForSeo.getDomainOverview(lead.domain)
                        ]);

                        if (backlinks || domainOverview) {
                            await supabase.from('audit_offpage').insert({
                                audit_id: auditId,
                                domain_rank: backlinks?.domain_rank,
                                backlinks_count: backlinks?.backlinks,
                                referring_domains_count: backlinks?.referring_domains,
                                organic_traffic: domainOverview?.organic_traffic,
                                top_keywords: domainOverview?.top_keywords
                            });
                        }
                    }

                    // AI Optimization
                    if (options.include_ai) {
                        console.log(`Running DataForSEO AI for ${lead.domain}...`);
                        const advice = await dataForSeo.getAiAdvice(lead.domain);
                        if (advice) {
                            await supabase.from('audit_ai').insert({
                                audit_id: auditId,
                                analysis_result: advice
                            });
                        }
                    }

                    // Deep On-Page (Instant)
                    if (options.include_onpage_advanced) {
                        console.log(`Running DataForSEO Deep On-Page for ${urlToAudit}...`);
                        const onPageData = await dataForSeo.getInstantOnPage(urlToAudit);

                        if (onPageData) {
                            await supabase.from('audit_onpage_advanced').insert({
                                audit_id: auditId,
                                ...onPageData
                            });
                        }
                    }
                }

                // 5. Score Calculation
                await computeLeadScore(supabase, leadId);

                await markAuditSuccess(supabase, auditId);
                console.log(`Audit ${auditId} completed successfully.`);

            } catch (err: unknown) {
                const error = err instanceof Error ? err : new Error(String(err));
                console.error(`Audit ${auditId} failed during processing:`, error);
                await markAuditFailed(supabase, auditId, error.message);
            }
        }

    } catch (error) {
        console.error('Core process error:', error);
    }
}


// --- Helpers ---

async function updateAuditStatus(supabase: any, auditId: string, status: string) {
    await supabase.from('audits').update({ status }).eq('id', auditId);
}

async function markAuditSuccess(supabase: any, auditId: string) {
    await supabase.from('audits').update({
        status: 'success',
        finished_at: new Date().toISOString(),
        error_message: null
    }).eq('id', auditId);
}

async function markAuditFailed(supabase: any, auditId: string, message: string) {
    await supabase.from('audits').update({
        status: 'failed',
        finished_at: new Date().toISOString(),
        error_message: message
    }).eq('id', auditId);
}
