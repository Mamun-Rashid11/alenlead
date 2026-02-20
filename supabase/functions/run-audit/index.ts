import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

/**
 * Run Audit Edge Function
 * 
 * Handles audit requests for saved leads. Creates an audit job in "queued" status
 * and returns immediately. The audit-worker cron function will pick it up and process.
 * 
 * Features:
 * - Deduplication: Returns cached results if domain was audited < 24h ago
 * - Rate limiting: Max 10 audits/hour per user
 * - User ownership validation: Only audit leads you own
 */

const corsHeaders = {
    'Access-Control-Allow-Origin': 'http://localhost:8080',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface AuditRequest {
    leadId: string;
    force?: boolean; // Future enhancement: force re-audit
}

serve(async (req) => {
    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
        return new Response(null, { headers: corsHeaders });
    }

    try {
        // Initialize Supabase client
        const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
        const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const supabase = createClient(supabaseUrl, supabaseKey);

        // Get user from auth header
        const authHeader = req.headers.get('Authorization');
        if (!authHeader) {
            return new Response(
                JSON.stringify({ error: 'Missing authorization header' }),
                { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Verify user token
        const token = authHeader.replace('Bearer ', '');
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);

        if (authError || !user) {
            return new Response(
                JSON.stringify({ error: 'Unauthorized' }),
                { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Parse request body
        const body = await req.json();
        const { leadId, force = false, options = {} } = body;

        if (!leadId) {
            return new Response(
                JSON.stringify({ error: 'leadId is required' }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Validate user owns this lead
        const { data: lead, error: leadError } = await supabase
            .from('leads')
            .select('id, domain, user_id')
            .eq('id', leadId)
            .single();

        if (leadError || !lead) {
            return new Response(
                JSON.stringify({ error: 'Lead not found' }),
                { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        if (lead.user_id !== user.id) {
            return new Response(
                JSON.stringify({ error: 'You do not own this lead' }),
                { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Check if lead has a valid URL/domain
        if (!lead.domain) {
            return new Response(
                JSON.stringify({ error: 'Lead has no domain/URL to audit' }),
                { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Rate limiting: Check audits in last hour
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const { data: recentAudits, error: rateLimitError } = await supabase
            .from('audits')
            .select('id')
            .eq('user_id', user.id)
            .gte('created_at', oneHourAgo);

        if (rateLimitError) {
            console.error('Rate limit check error:', rateLimitError);
        } else if (recentAudits && recentAudits.length >= 10) {
            return new Response(
                JSON.stringify({ error: 'Rate limit exceeded. Maximum 10 audits per hour.' }),
                { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        // Deduplication: Check if this domain was audited recently (< 24h)
        if (!force) {
            const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

            // Normalize domain for comparison (lowercase, remove www)
            const normalizedDomain = lead.domain.toLowerCase().replace(/^www\./, '');

            const { data: recentAudit, error: dedupeError } = await supabase
                .from('audits')
                .select('id, finished_at, status')
                .eq('lead_id', leadId)
                .eq('status', 'success')
                .gte('finished_at', twentyFourHoursAgo)
                .order('finished_at', { ascending: false })
                .limit(1)
                .single();

            if (!dedupeError && recentAudit) {
                console.log(`Returning cached audit ${recentAudit.id} for lead ${leadId}`);
                return new Response(
                    JSON.stringify({
                        auditId: recentAudit.id,
                        cached: true,
                        message: 'Returning recent audit results (< 24h old)'
                    }),
                    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
                );
            }
        }

        // Create new audit in "queued" status
        const { data: newAudit, error: createError } = await supabase
            .from('audits')
            .insert({
                lead_id: leadId,
                user_id: user.id,
                status: 'queued',
                options: options // Store options
            })
            .select()
            .single();

        if (createError || !newAudit) {
            console.error('Failed to create audit:', createError);
            return new Response(
                JSON.stringify({ error: 'Failed to create audit job' }),
                { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
        }

        console.log(`Created audit ${newAudit.id} for lead ${leadId}`);

        // Return immediately - worker will process it
        return new Response(
            JSON.stringify({
                auditId: newAudit.id,
                cached: false,
                status: 'queued',
                message: 'Audit queued for processing'
            }),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );

    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : 'Internal server error';
        console.error('Error:', errorMessage);
        return new Response(
            JSON.stringify({ error: errorMessage }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
    }
});
