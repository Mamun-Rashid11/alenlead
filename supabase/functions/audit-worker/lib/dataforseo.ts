/**
 * DataForSEO API Client
 * 
 * Handles interaction with DataForSEO APIs for Backlinks, SERP, and AI Optimization.
 */

const BASE_URL = "https://api.dataforseo.com/v3";

interface DataForSEOConfig {
    login: string;
    password: string;
}

export class DataForSEO {
    private authHeader: string;

    constructor(config: DataForSEOConfig) {
        if (!config.login || !config.password) {
            throw new Error("DataForSEO credentials missing");
        }
        // Create Basic Auth header
        this.authHeader = `Basic ${btoa(`${config.login}:${config.password}`)}`;
    }

    private async request(endpoint: string, data: any): Promise<any> {
        const response = await fetch(`${BASE_URL}${endpoint}`, {
            method: "POST",
            headers: {
                "Authorization": this.authHeader,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(data)
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`DataForSEO API Error (${response.status}): ${errorText}`);
        }

        const json = await response.json();
        if (json.tasks_error > 0) {
            throw new Error(`DataForSEO Task Error: ${JSON.stringify(json.tasks?.[0]?.status_message)}`);
        }

        return json.tasks?.[0]?.result?.[0];
    }

    /**
     * Get Backlinks Summary (Authority, Backlinks count)
     */
    async getBacklinksSummary(domain: string) {
        // Remove protocol and slashes for pure domain
        const target = domain.replace(/https?:\/\//, '').replace(/\/$/, '');

        const payload = [{
            target: target,
            internal_list_limit: 1 // We just want the summary
        }];

        try {
            const result = await this.request("/backlinks/summary/live", payload);
            return {
                domain_rank: result.info?.rank, // DataForSEO Rank (0-1000)
                backlinks: result.info?.backlinks,
                referring_domains: result.info?.referring_domains
            };
        } catch (err) {
            console.error("Backlinks API failed:", err);
            return null;
        }
    }

    /**
     * Get SERP Overview (Organic Traffic, Keywords)
     * using DataForSEO Labs API for better domain overview
     */
    async getDomainOverview(domain: string) {
        const target = domain.replace(/https?:\/\//, '').replace(/\/$/, '');

        // Use Ranked Keywords to estimate traffic and get top keywords
        const payload = [{
            target: target,
            location_code: 2840, // US
            language_code: "en",
            limit: 5,
            order_by: ["keyword_info.search_volume,desc"]
        }];

        try {
            const result = await this.request("/dataforseo_labs/google/ranked_keywords/live", payload);

            // Calculate estimated traffic (very rough approx sum of (volume * click_prob))
            // DataForSEO Labs provides 'metrics' in the result which might have organic traffic totals
            const metrics = result.metrics?.organic;

            const topKeywords = result.items?.map((item: any) => ({
                keyword: item.keyword_data?.keyword,
                volume: item.keyword_data?.keyword_info?.search_volume,
                rank: item.ranked_serp_element?.serp_item?.rank_group
            })) || [];

            return {
                organic_traffic: metrics?.etv || 0, // Estimated Traffic Volume
                keywords_count: metrics?.count || 0,
                top_keywords: topKeywords
            };
        } catch (err) {
            console.error("SERP/Labs API failed:", err);
            return null;
        }
    }

    /**
     * AI Optimization (LLM Scraper)
     */
    async getAiAdvice(domain: string, goal: string = "SEO Audit") {
        const payload = [{
            keyword: `Analyze ${domain} for SEO purposes. Provide 3 critical technical improvements and 3 content strategy ideas. keep it concise.`,
            location_code: 2840,
            language_code: "en",
            force_web_search: false
        }];

        // User requested: ai_optimization/chat_gpt/llm_scraper/live/advanced (Check if valid endpoint in docs, assuming standard structure)
        // Adjust endpoint based on user provided curl: /v3/ai_optimization/chat_gpt/llm_scraper/live/advanced
        try {
            const result = await this.request("/ai_optimization/chat_gpt/llm_scraper/live/advanced", payload);
            return result.items?.[0]?.text || null;
        } catch (err) {
            console.error("AI API failed:", err);
            return null;
        }
    }

    /**
     * Instant On-Page Audit (Single Page)
     * Uses v3/on_page/instant_pages endpoint
     */
    async getInstantOnPage(url: string) {
        const payload = [{
            url: url,
            enable_javascript: false,
            check_spell: false
        }];

        try {
            const result = await this.request("/on_page/instant_pages", payload);
            const items = result.items?.[0]; // The page data

            if (!items) return null;

            // Extract useful metrics
            return {
                duplicate_title: items.meta?.duplicate_title ? 1 : 0,
                duplicate_description: items.meta?.duplicate_description ? 1 : 0,
                duplicate_content: items.meta?.duplicate_content ? 1 : 0,
                broken_links: items.meta?.external_links_count + items.meta?.internal_links_count > 0 ? (items.meta?.broken_links_count || 0) : 0, // Placeholder mapping, instant_pages returns specific checks

                // For instant_pages, specific "counts" of errors might be in separate checks object or implied.
                // Let's rely on what's available. The 'checks' object is rich.

                non_indexable: items.checks?.is_broken ? 1 : (items.checks?.is_4xx || items.checks?.is_5xx ? 1 : 0),
                size_issues: items.size > 5000000 ? 1 : 0, // > 5MB

                // Store full JSON for deeper analysis if we want to show specific errors later
                raw_json: items
            };
        } catch (err) {
            console.error("On-Page Instant API failed:", err);
            return null;
        }
    }
}
