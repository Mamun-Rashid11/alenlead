import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// Define interfaces for the data we need
interface AuditData {
    company_name: string;
    url: string;
    domain: string;
    audits?: {
        created_at: string;
        audit_pagespeed?: {
            performance_score: number;
            accessibility_score: number;
            best_practices_score: number;
            seo_score: number;
            lcp_ms: number;
            cls: number;
            inp_ms: number;
            raw_json?: any;
        }[];
        audit_onpage?: {
            title: string;
            meta_description: string;
            h1_tags: string[];
            is_https: boolean;
            images_missing_alt_count: number;
            internal_links_count: number;
            external_links_count: number;
            canonical?: string;
            robots_meta?: string;
            has_schema?: boolean;
            schema_types?: string[];
            has_sitemap?: boolean;
            has_robots_txt?: boolean;
        }[];
        audit_offpage?: {
            domain_rank: number;
            backlinks_count: number;
            referring_domains_count: number;
            organic_traffic: number;
            top_keywords: { keyword: string; volume: number; rank: number }[];
        }[];
        audit_ai?: {
            analysis_result: string;
        }[];
        audit_onpage_advanced?: {
            duplicate_title: number;
            duplicate_description: number;
            duplicate_content: number;
            broken_links: number;
            non_indexable: number;
            size_issues: number;
        }[];
    }[];
    lead_scores?: {
        score: number;
        opportunity_level: string;
    }[];
}

const COLORS = {
    primary: [40, 40, 40] as [number, number, number],
    secondary: [100, 100, 100] as [number, number, number],
    accent: [0, 100, 200] as [number, number, number],
    bgLight: [245, 247, 250] as [number, number, number],
    tableHeader: [66, 66, 66] as [number, number, number],
    tableHeaderAlt: [44, 62, 80] as [number, number, number],
    aiSection: [240, 240, 255] as [number, number, number],
};

// Helper: Check for page break
const checkPageBreak = (doc: jsPDF, currentY: number, threshold: number = 60): number => {
    if (currentY > doc.internal.pageSize.height - threshold) {
        doc.addPage();
        return 20; // New page top margin
    }
    return currentY;
};

// Helper: Header
const renderHeader = (doc: jsPDF, lead: AuditData): number => {
    const companyName = lead.company_name || 'Unknown Company';

    doc.setFontSize(22);
    doc.setTextColor(...COLORS.primary);
    doc.text("Website Audit Report", 14, 20);

    doc.setFontSize(12);
    doc.setTextColor(...COLORS.secondary);
    doc.text(`Generated for: ${companyName}`, 14, 30);
    doc.text(`URL: ${lead.url || lead.domain || 'N/A'}`, 14, 36);
    doc.text(`Date: ${new Date().toLocaleDateString()}`, 14, 42);

    return 55;
};

// Helper: Summary Score
const renderSummaryScore = (doc: jsPDF, lead: AuditData, currentY: number): number => {
    const score = lead.lead_scores?.[0];
    if (!score) return currentY;

    const pageWidth = doc.internal.pageSize.width;
    doc.setFillColor(...COLORS.bgLight);
    doc.roundedRect(14, currentY, pageWidth - 28, 25, 3, 3, 'F');

    doc.setFontSize(14);
    doc.setTextColor(...COLORS.primary);
    doc.text("Overall Lead Score", 20, currentY + 16);

    doc.setFontSize(24);
    doc.setTextColor(...COLORS.accent);
    doc.text(`${score.score ?? 0}/100`, pageWidth - 50, currentY + 16);

    doc.setFontSize(10);
    doc.setTextColor(...COLORS.secondary);
    const opportunityLevel = score.opportunity_level ? score.opportunity_level.toUpperCase() : 'UNKNOWN';
    doc.text(`Opportunity Level: ${opportunityLevel}`, pageWidth - 50, currentY + 22);

    return currentY + 35;
};

// Helper: PageSpeed Scores
const renderPageSpeedScores = (doc: jsPDF, pagespeed: any, currentY: number): number => {
    doc.setFontSize(16);
    doc.setTextColor(...COLORS.primary);
    doc.text("Core Web Vitals & Performance", 14, currentY);
    currentY += 10;

    const scores = [
        ['Performance', pagespeed.performance_score],
        ['Accessibility', pagespeed.accessibility_score],
        ['Best Practices', pagespeed.best_practices_score],
        ['SEO', pagespeed.seo_score],
    ];

    autoTable(doc, {
        startY: currentY,
        head: [['Metric', 'Score']],
        body: scores.map(([name, val]) => [name, val !== null && val !== undefined ? `${val}/100` : 'N/A']),
        theme: 'grid',
        headStyles: { fillColor: COLORS.tableHeader },
        styles: { fontSize: 12 },
    });

    return (doc as any).lastAutoTable.finalY + 15;
};

// Helper: Web Vitals
const renderWebVitals = (doc: jsPDF, pagespeed: any, currentY: number): number => {
    doc.setFontSize(14);
    doc.text("Field Metrics (Core Web Vitals)", 14, currentY);
    currentY += 8;

    const vitals = [
        ['Largest Contentful Paint (LCP)', pagespeed.lcp_ms ? `${(pagespeed.lcp_ms / 1000).toFixed(2)}s` : 'N/A'],
        ['Cumulative Layout Shift (CLS)', pagespeed.cls !== null && pagespeed.cls !== undefined ? pagespeed.cls.toFixed(3) : 'N/A'],
        ['Interaction to Next Paint (INP)', pagespeed.inp_ms !== null && pagespeed.inp_ms !== undefined ? `${pagespeed.inp_ms.toFixed(0)}ms` : 'N/A'],
    ];

    autoTable(doc, {
        startY: currentY,
        head: [['Metric', 'Value']],
        body: vitals,
        theme: 'striped',
        headStyles: { fillColor: COLORS.secondary },
    });

    return (doc as any).lastAutoTable.finalY + 20;
};

// Helper: Detailed Performance (Lab Data)
const renderDetailedPerformance = (doc: jsPDF, rawJson: any, currentY: number): number => {
    if (!rawJson?.lighthouseResult?.audits) return currentY;

    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("Lab Data (Detailed Performance)", 14, currentY);
    currentY += 10;

    const audits = rawJson.lighthouseResult.audits;
    const metrics = [
        ['First Contentful Paint (FCP)', audits['first-contentful-paint']?.displayValue],
        ['Speed Index', audits['speed-index']?.displayValue],
        ['Total Blocking Time', audits['total-blocking-time']?.displayValue],
        ['Time to Interactive', audits['interactive']?.displayValue],
    ].filter(([_, val]) => val); // Filter out missing

    if (metrics.length === 0) return currentY;

    autoTable(doc, {
        startY: currentY,
        head: [['Metric', 'Value']],
        body: metrics,
        theme: 'grid',
        headStyles: { fillColor: COLORS.tableHeaderAlt },
        styles: { fontSize: 10 },
    });

    return (doc as any).lastAutoTable.finalY + 15;
};

// Helper: Opportunities
const renderOpportunities = (doc: jsPDF, rawJson: any, currentY: number): number => {
    if (!rawJson?.lighthouseResult?.audits) return currentY;

    // Identify opportunities (audits with type 'opportunity' and score < 1)
    const audits = rawJson.lighthouseResult.audits;
    const opportunities = Object.values(audits)
        .filter((a: any) => a.details?.type === 'opportunity' && (a.score === null || a.score < 0.9))
        .sort((a: any, b: any) => (a.score || 0) - (b.score || 0)) // Sort by score ascending (worst first)
        .slice(0, 5) // Top 5
        .map((a: any) => [
            a.title,
            a.details?.overallSavingsMs ? `${(a.details.overallSavingsMs / 1000).toFixed(2)}s` :
                (a.details?.overallSavingsBytes ? `${(a.details.overallSavingsBytes / 1024).toFixed(0)} KB` : '-')
        ]);

    if (opportunities.length === 0) return currentY;

    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("Top Optimization Opportunities", 14, currentY);
    currentY += 10;

    autoTable(doc, {
        startY: currentY,
        head: [['Opportunity', 'Est. Savings']],
        body: opportunities,
        theme: 'striped',
        headStyles: { fillColor: [200, 100, 0] }, // Orange/Red for warning
        styles: { fontSize: 10 },
    });

    return (doc as any).lastAutoTable.finalY + 15;
};

// Helper: Diagnostics
const renderDiagnostics = (doc: jsPDF, rawJson: any, currentY: number): number => {
    if (!rawJson?.lighthouseResult?.audits) return currentY;

    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("Diagnostics", 14, currentY);
    currentY += 10;

    const audits = rawJson.lighthouseResult.audits;
    const diagnostics = [
        ['DOM Size', audits['dom-size']?.displayValue],
        ['Main Thread Work', audits['mainthread-work-breakdown']?.displayValue],
        ['Third-Party Code', audits['third-party-summary']?.displayValue],
    ].filter(([_, val]) => val);

    if (diagnostics.length === 0) return currentY;

    autoTable(doc, {
        startY: currentY,
        head: [['Diagnostic', 'Info']],
        body: diagnostics,
        theme: 'plain',
        styles: { fontSize: 10 },
    });

    return (doc as any).lastAutoTable.finalY + 15;
}

// Helper: On-Page SEO
const renderOnPageSEO = (doc: jsPDF, onpage: any, currentY: number): number => {
    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("On-Page SEO Analysis", 14, currentY);
    currentY += 10;

    const seoData = [
        ['Title Tag', onpage.title || 'Missing'],
        ['Meta Description', onpage.meta_description || 'Missing'],
        ['H1 Tag', Array.isArray(onpage.h1_tags) && onpage.h1_tags.length > 0 ? onpage.h1_tags[0] : 'Missing'],
        ['SSL (HTTPS)', onpage.is_https ? 'Yes' : 'No'],
        ['Internal Links', onpage.internal_links_count ?? 0],
        ['External Links', onpage.external_links_count ?? 0],
        ['Images Missing Alt', onpage.images_missing_alt_count ?? 0],
    ];

    autoTable(doc, {
        startY: currentY,
        body: seoData,
        theme: 'plain',
        styles: { fontSize: 10, cellPadding: 2 },
        columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 50 },
            1: { cellWidth: 'auto' }
        },
    });

    return (doc as any).lastAutoTable.finalY + 15;
};

// Helper: Technical SEO
const renderTechnicalSEO = (doc: jsPDF, onpage: any, currentY: number): number => {
    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("Technical SEO & Structure", 14, currentY);
    currentY += 10;

    const techData = [
        ['Canonical URL', onpage.canonical || 'Missing/Default'],
        ['Robots Meta', onpage.robots_meta || 'None'],
        ['Robots.txt', onpage.has_robots_txt ? 'Found' : 'Missing'],
        ['XML Sitemap', onpage.has_sitemap ? 'Found' : 'Missing'],
        ['Schema Markup', onpage.has_schema ? `Detected (${onpage.schema_types?.join(', ') || 'Unknown'})` : 'None'],
    ];

    autoTable(doc, {
        startY: currentY,
        head: [['Feature', 'Status']],
        body: techData,
        theme: 'grid',
        headStyles: { fillColor: COLORS.tableHeaderAlt },
        styles: { fontSize: 10 },
        columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 60 },
            1: { cellWidth: 'auto' }
        },
    });

    return (doc as any).lastAutoTable.finalY + 15;
};

// Helper: DataForSEO Off-Page
const renderOffPageSEO = (doc: jsPDF, offpage: any, currentY: number): number => {
    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("Authority & Backlinks (DataForSEO)", 14, currentY);
    currentY += 10;

    const data = [
        ['Domain Authority', offpage.domain_rank ? `${offpage.domain_rank}/1000` : 'N/A'],
        ['Total Backlinks', offpage.backlinks_count?.toLocaleString() || '0'],
        ['Referring Domains', offpage.referring_domains_count?.toLocaleString() || '0'],
        ['Est. Organic Traffic', offpage.organic_traffic?.toLocaleString() || '0'],
    ];

    autoTable(doc, {
        startY: currentY,
        head: [['Metric', 'Value']],
        body: data,
        theme: 'grid',
        headStyles: { fillColor: [0, 50, 100] }, // Deep blue
        styles: { fontSize: 11 },
    });

    currentY = (doc as any).lastAutoTable.finalY + 15;

    // Top Keywords
    if (offpage.top_keywords && offpage.top_keywords.length > 0) {
        currentY = checkPageBreak(doc, currentY);
        doc.setFontSize(14);
        doc.text("Top Ranking Keywords", 14, currentY);
        currentY += 8;

        const keywords = offpage.top_keywords.map((k: any) => [
            k.keyword,
            k.rank,
            k.volume?.toLocaleString() || '-'
        ]);

        autoTable(doc, {
            startY: currentY,
            head: [['Keyword', 'Rank', 'Volume']],
            body: keywords,
            theme: 'striped',
            headStyles: { fillColor: [0, 50, 100] },
        });

        currentY = (doc as any).lastAutoTable.finalY + 15;
    }

    return currentY;
};

// Helper: Deep On-Page (Advanced)
const renderOnPageAdvanced = (doc: jsPDF, advanced: any, currentY: number): number => {
    currentY = checkPageBreak(doc, currentY);
    doc.setFontSize(16);
    doc.text("Deep On-Page Diagnostics (DataForSEO)", 14, currentY);
    currentY += 10;

    const data = [
        ['Duplicate Title Tags', advanced.duplicate_title ?? '0'],
        ['Duplicate Descriptions', advanced.duplicate_description ?? '0'],
        ['Duplicate Content', advanced.duplicate_content ?? '0'],
        ['Broken Links', advanced.broken_links ?? '0'],
        ['Non-Indexable Pages', advanced.non_indexable ?? '0'],
        ['Large Pages (>5MB)', advanced.size_issues ?? '0'],
    ];

    autoTable(doc, {
        startY: currentY,
        head: [['Issue', 'Count']],
        body: data,
        theme: 'striped',
        headStyles: { fillColor: [100, 0, 50] }, // Dark Red/Purple
        styles: { fontSize: 11 },
    });

    return (doc as any).lastAutoTable.finalY + 15;
};

// Helper: AI Insights
const renderAiInsights = (doc: jsPDF, aiData: any, currentY: number): number => {
    if (!aiData?.analysis_result) return currentY;

    currentY = checkPageBreak(doc, currentY, 100); // Need more space for AI text
    doc.setFontSize(16);
    doc.text("AI Optimization Insights", 14, currentY);
    currentY += 10;

    doc.setFontSize(10);
    doc.setTextColor(50, 50, 50);

    // Split text to fit page
    const splitText = doc.splitTextToSize(aiData.analysis_result, doc.internal.pageSize.width - 28);
    doc.text(splitText, 14, currentY);

    return currentY + (splitText.length * 5) + 15;
};


export const generateLeadAuditPDF = (lead: AuditData) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;

    let currentY = renderHeader(doc, lead);

    currentY = renderSummaryScore(doc, lead, currentY);

    // Latest Audit Data
    const sortedAudits = lead.audits?.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) || [];
    const latestAudit = sortedAudits[0];
    const pagespeed = latestAudit?.audit_pagespeed?.[0];
    const onpage = latestAudit?.audit_onpage?.[0];
    const offpage = latestAudit?.audit_offpage?.[0];
    const aiData = latestAudit?.audit_ai?.[0];
    const onpageAdvanced = latestAudit?.audit_onpage_advanced?.[0];

    // 1. PageSpeed Section
    if (pagespeed) {
        currentY = renderPageSpeedScores(doc, pagespeed, currentY);
        currentY = renderWebVitals(doc, pagespeed, currentY);

        // Detailed Sections (New)
        if (pagespeed.raw_json) {
            currentY = renderDetailedPerformance(doc, pagespeed.raw_json, currentY);
            currentY = renderOpportunities(doc, pagespeed.raw_json, currentY);
            currentY = renderDiagnostics(doc, pagespeed.raw_json, currentY);
        } else {
            // Fallback if raw_json is missing
            currentY = checkPageBreak(doc, currentY);
            doc.setFontSize(14);
            doc.setTextColor(150, 150, 150);
            doc.text("Detailed performance data not available for this audit.", 14, currentY);
            currentY += 10;
        }
    } else {
        currentY = checkPageBreak(doc, currentY);
        doc.setFontSize(14);
        doc.setTextColor(150, 150, 150);
        doc.text("PageSpeed data not available.", 14, currentY);
        currentY += 10;
    }

    // 2. On-Page Section
    if (onpage) {
        currentY = renderOnPageSEO(doc, onpage, currentY);
        currentY = renderTechnicalSEO(doc, onpage, currentY);
    } else {
        currentY = checkPageBreak(doc, currentY);
        doc.setFontSize(14);
        doc.setTextColor(150, 150, 150);
        doc.text("On-Page SEO data not available.", 14, currentY);
        currentY += 10;
    }

    // 3. Deep On-Page Section (Optional/Paid)
    if (onpageAdvanced) {
        currentY = renderOnPageAdvanced(doc, onpageAdvanced, currentY);
    }

    // 4. Off-Page Section (Optional/Paid)
    if (offpage) {
        currentY = renderOffPageSEO(doc, offpage, currentY);
    }

    // 5. AI Section (Optional/Paid)
    if (aiData) {
        currentY = renderAiInsights(doc, aiData, currentY);
    }

    // Footer
    const pageCount = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(10);
        doc.setTextColor(150);
        doc.text(`Page ${i} of ${pageCount}`, pageWidth / 2, doc.internal.pageSize.height - 10, { align: 'center' });
    }

    const safeFilename = (lead.company_name || 'audit').replace(/[^a-z0-9]/gi, '_');
    const finalFilename = `${safeFilename}_audit_report.pdf`;

    console.log("Saving PDF as:", finalFilename);

    try {
        doc.save(finalFilename);
        console.log("PDF saved via doc.save");
    } catch (err) {
        console.error("doc.save failed:", err);
        alert("Failed to save PDF: " + (err instanceof Error ? err.message : String(err)));
    }
};
