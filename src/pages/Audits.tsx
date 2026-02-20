import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { Play, CheckCircle2, XCircle, Clock, Loader2, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { generateLeadAuditPDF } from "@/lib/reportGenerator";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

interface Lead {
    id: string;
    company_name: string;
    domain: string;
    url: string;
}

interface Audit {
    id: string;
    lead_id: string;
    status: 'queued' | 'running' | 'success' | 'failed';
    created_at: string;
    finished_at: string | null;
    error_message: string | null;
}

interface LeadScore {
    lead_id: string;
    score: number;
    opportunity_level: 'high' | 'medium' | 'low';
    updated_at: string;
}

interface LeadWithAudit extends Lead {
    audits?: Audit[];
    lead_scores?: LeadScore[];
}

// Search history filter state
interface SearchHistory {
    id: string;
    keyword: string;
    location: string;
    created_at: string;
}

const Audits = () => {
    const [leads, setLeads] = useState<LeadWithAudit[]>([]);
    const [loading, setLoading] = useState(true);
    const [runningAudits, setRunningAudits] = useState<Set<string>>(new Set());

    const [searches, setSearches] = useState<SearchHistory[]>([]);
    const [selectedSearchId, setSelectedSearchId] = useState<string>('');

    // Pagination State
    const [currentPage, setCurrentPage] = useState(1);
    const [totalCount, setTotalCount] = useState(0);
    const itemsPerPage = 20;

    useEffect(() => {
        fetchRecentSearches();
    }, []);

    useEffect(() => {
        // Reset to page 1 when filter changes
        setCurrentPage(1);
    }, [selectedSearchId]);

    useEffect(() => {
        fetchLeadsWithAudits();

        // Poll for updates every 5 seconds
        const interval = setInterval(fetchLeadsWithAudits, 5000);
        return () => clearInterval(interval);
    }, [selectedSearchId, currentPage]); // Re-fetch when filter or page changes

    const fetchRecentSearches = async () => {
        try {
            const { data, error } = await supabase
                .from('search_history')
                .select('id, keyword, location, created_at')
                .order('created_at', { ascending: false })
                .limit(20);

            if (error) throw error;
            setSearches(data || []);
        } catch (error) {
            console.error('Error fetching searches:', error);
        }
    };

    const fetchLeadsWithAudits = async () => {
        // Don't set loading to true on polling updates to avoid flicker, only on filter/page change
        // We can check if leads are empty (initial load) to set loading
        if (leads.length === 0) setLoading(true);

        try {
            const from = (currentPage - 1) * itemsPerPage;
            const to = from + itemsPerPage - 1;

            let query = supabase
                .from('leads')
                .select(`
          id,
          company_name,
          domain,
          url,
          audits (
            id,
            lead_id,
            status,
            created_at,
            finished_at,
            error_message
          ),
          lead_scores (
            lead_id,
            score,
            opportunity_level,
            updated_at
          )
        `, { count: 'exact' })
                .order('created_at', { ascending: false })
                .range(from, to);

            // Apply filter if selected
            if (selectedSearchId) {
                query = query.eq('search_id', selectedSearchId);
            }

            const { data, error, count } = await query;

            if (error) throw error;
            setLeads(data || []);
            if (count !== null) setTotalCount(count);

        } catch (error) {
            console.error('Error fetching leads:', error);
        } finally {
            setLoading(false);
        }
    };

    const [includeOffPage, setIncludeOffPage] = useState(false);
    const [includeAi, setIncludeAi] = useState(false);
    const [includeOnPageAdvanced, setIncludeOnPageAdvanced] = useState(false);

    const runAudit = async (leadId: string) => {
        setRunningAudits(prev => new Set(prev).add(leadId));

        try {
            const { data: result, error } = await supabase.functions.invoke('run-audit', {
                body: {
                    leadId,
                    options: {
                        include_offpage: includeOffPage,
                        include_ai: includeAi,
                        include_onpage_advanced: includeOnPageAdvanced
                    }
                }
            });

            if (error) {
                console.error('Audit failed:', error);
                const errorMessage = error instanceof Error ? error.message : 'Failed to start audit';
                alert(errorMessage);
            } else {
                console.log('Audit started:', result);
                // Refresh data immediately
                await fetchLeadsWithAudits();
            }
        } catch (error) {
            console.error('Error starting audit:', error);
            alert('Failed to start audit');
        } finally {
            setRunningAudits(prev => {
                const next = new Set(prev);
                next.delete(leadId);
                return next;
            });
        }
    };



    const handleDownloadReport = async (leadId: string) => {
        try {
            // Fetch full audit details
            const { data, error } = await supabase
                .from('leads')
                .select(`
                    id, company_name, url, domain,
                    lead_scores (score, opportunity_level),
                    audits (
                        created_at,
                        audit_pagespeed (
                            performance_score, accessibility_score, best_practices_score, seo_score,
                            lcp_ms, cls, inp_ms, raw_json
                        ),
                        audit_onpage (
                            title, meta_description, h1_tags, is_https,
                            images_missing_alt_count, internal_links_count, external_links_count,
                            canonical, robots_meta, has_schema, schema_types, has_sitemap, has_robots_txt
                        ),
                        audit_offpage (
                            domain_rank, backlinks_count, referring_domains_count, organic_traffic, top_keywords
                        ),
                        audit_ai (
                            analysis_result
                        ),
                        audit_onpage_advanced (
                            duplicate_title, duplicate_description, duplicate_content, broken_links, non_indexable, size_issues
                        )
                    )
                `)
                .eq('id', leadId)
                .single();

            if (error) {
                console.error("Supabase Error:", error);
                throw error;
            }
            console.log("Fetched Audit Data:", data);

            if (data) {
                // Sort arrays to get latest if multiple exist (though usually 1-to-1 or latest)
                // Type assertion or simple safe access
                try {
                    console.log("Generating report for:", data);
                    generateLeadAuditPDF(data as any);
                } catch (genError) {
                    console.error("PDF Generation Error:", genError);
                    alert("Failed to generate PDF. Check console.");
                }
            } else {
                console.warn("No data found for lead:", leadId);
            }

        } catch (error) {
            console.error("Failed to generate report:", error);
            alert("Failed to download report");
        }
    };

    const getLatestAudit = (lead: LeadWithAudit): Audit | null => {
        if (!lead.audits || lead.audits.length === 0) return null;
        return lead.audits.sort((a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )[0];
    };

    const getStatusBadge = (status: string) => {
        const styles = {
            queued: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
            running: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
            success: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
            failed: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
        };

        const icons = {
            queued: <Clock className="w-4 h-4" />,
            running: <Loader2 className="w-4 h-4 animate-spin" />,
            success: <CheckCircle2 className="w-4 h-4" />,
            failed: <XCircle className="w-4 h-4" />,
        };

        return (
            <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${styles[status as keyof typeof styles]}`}>
                {icons[status as keyof typeof icons]}
                {status}
            </span>
        );
    };

    const getOpportunityBadge = (level: string) => {
        const styles = {
            high: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
            medium: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
            low: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
            failed: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
        };

        return (
            <span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${styles[level as keyof typeof styles]}`}>
                {level.toUpperCase()}
            </span>
        );
    };

    if (loading && leads.length === 0) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
        );
    }

    // Helper to safely get the score object whether it's an array or single object
    const getLeadScore = (lead: LeadWithAudit): LeadScore | undefined => {
        if (!lead.lead_scores) return undefined;
        if (Array.isArray(lead.lead_scores)) {
            return lead.lead_scores[0];
        }
        return lead.lead_scores as unknown as LeadScore;
    };

    return (
        <div className="p-6 md:p-8 lg:p-12">
            <div className="max-w-[1600px] mx-auto space-y-8">
                <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                            Website Audits
                        </h1>
                        <p className="text-slate-500 dark:text-slate-400 mt-2 text-lg">
                            Run performance and SEO audits on your leads' websites.
                        </p>
                    </div>

                    <div className="flex flex-col md:flex-row gap-4 items-end">
                        <div className="flex items-center gap-4 text-sm">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={includeOffPage}
                                    onChange={(e) => setIncludeOffPage(e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
                                />
                                <span className="text-slate-700 dark:text-slate-300">Include Off-Page SEO (Paid)</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={includeAi}
                                    onChange={(e) => setIncludeAi(e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
                                />
                                <span className="text-slate-700 dark:text-slate-300">Include AI Optimization (Paid)</span>
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={includeOnPageAdvanced}
                                    onChange={(e) => setIncludeOnPageAdvanced(e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary"
                                />
                                <span className="text-slate-700 dark:text-slate-300">Deep On-Page (Paid)</span>
                            </label>
                        </div>

                        <div className="w-full md:w-72">
                            <label htmlFor="search-filter" className="sr-only">Filter by Search</label>
                            <select
                                id="search-filter"
                                value={selectedSearchId}
                                onChange={(e) => {
                                    setSelectedSearchId(e.target.value);
                                    setLeads([]); // Clear current leads to show loading state if desired, or keep them
                                    setLoading(true);
                                }}
                                className="w-full h-10 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                            >
                                <option value="">All Audits</option>
                                {searches.map((search) => (
                                    <option key={search.id} value={search.id}>
                                        {search.keyword} {search.location ? `- ${search.location}` : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                </header>

                <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-sm">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                                    <th className="px-6 py-4 text-left font-semibold text-slate-900 dark:text-white">Company</th>
                                    <th className="px-6 py-4 text-left font-semibold text-slate-900 dark:text-white">Domain</th>
                                    <th className="px-6 py-4 text-left font-semibold text-slate-900 dark:text-white">Status</th>
                                    <th className="px-6 py-4 text-left font-semibold text-slate-900 dark:text-white">Score</th>
                                    <th className="px-6 py-4 text-left font-semibold text-slate-900 dark:text-white">Opportunity</th>
                                    <th className="px-6 py-4 text-left font-semibold text-slate-900 dark:text-white">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                {leads.length === 0 && !loading ? (
                                    <tr>
                                        <td colSpan={6} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                                            No leads found. {selectedSearchId ? 'Try selecting a different search or "All Audits".' : 'Search for leads first on the Lead Search page.'}
                                        </td>
                                    </tr>
                                ) : (
                                    leads.map((lead) => {
                                        const latestAudit = getLatestAudit(lead);
                                        const score = getLeadScore(lead);
                                        const isRunning = runningAudits.has(lead.id) || latestAudit?.status === 'queued' || latestAudit?.status === 'running';

                                        return (
                                            <tr key={lead.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                                                <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">
                                                    {lead.company_name}
                                                </td>
                                                <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                                                    {lead.domain || lead.url || '—'}
                                                </td>
                                                <td className="px-6 py-4">
                                                    {latestAudit ? getStatusBadge(latestAudit.status) : <span className="text-slate-400">—</span>}
                                                </td>
                                                <td className="px-6 py-4">
                                                    {score ? (
                                                        <span className="font-semibold text-slate-900 dark:text-white">
                                                            {score.score}/100
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400">—</span>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4">
                                                    {score ? getOpportunityBadge(score.opportunity_level) : <span className="text-slate-400">—</span>}
                                                </td>
                                                <td className="px-6 py-4">
                                                    <button
                                                        onClick={() => runAudit(lead.id)}
                                                        disabled={isRunning || !lead.domain}
                                                        className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                                    >
                                                        {isRunning ? (
                                                            <Loader2 className="w-4 h-4 animate-spin" />
                                                        ) : (
                                                            <Play className="w-4 h-4" />
                                                        )}
                                                        {isRunning ? 'Running...' : 'Run Audit'}
                                                    </button>
                                                    {latestAudit?.status === 'success' && (
                                                        <button
                                                            onClick={() => handleDownloadReport(lead.id)}
                                                            className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                                                            title="Download Report"
                                                        >
                                                            <Download className="w-4 h-4" />
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Footer */}
                    <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50">
                        <div className="text-sm text-slate-500 dark:text-slate-400">
                            Showing <span className="font-medium">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-medium">{Math.min(currentPage * itemsPerPage, totalCount)}</span> of <span className="font-medium">{totalCount}</span> results
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-md text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                                <ChevronLeft className="w-4 h-4" />
                                Previous
                            </button>
                            <button
                                onClick={() => setCurrentPage(p => p + 1)}
                                disabled={currentPage * itemsPerPage >= totalCount}
                                className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-md text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                                Next
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Audits;
