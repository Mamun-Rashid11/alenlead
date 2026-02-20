import { useState, useCallback, useEffect, useMemo } from "react";
import { Search, Download, Loader2, CheckCircle2, AlertCircle, History, Clock, Maximize2, Minimize2, Trash2, Filter } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { createClient } from "@supabase/supabase-js";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Initialize Supabase Client
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

/**
 * ============================================
 * GOOGLE PLACES API CONFIGURATION
 * ============================================
 */
const DELAY_BETWEEN_REQUESTS = 2000; // 2 seconds between paginated requests

// History Item Interface
interface SearchHistoryItem {
  id: string;
  created_at: string;
  keyword: string;
  location: string;
  result_count: number;
}

// Lead data interface - expanded with requested fields
interface Lead {
  companyName: string;
  phoneNumber: string;
  email: string;
  jobTitle: string;
  city: string;
  state: string;
  fullAddress: string;
  country: string;
  domain: string;
  url: string;
  businessProfile: string; // Google Maps URL
  index: number;
  rankGroup: string;
  rankAbsolute: number;
  rating: number;
  ratingCount: number;
  latitude: number;
  longitude: number;
  isClaimed: boolean;
  placeId: string;
}

type SearchStatus = "idle" | "loading" | "success" | "error";

const Index = () => {
  const { user } = useAuth();
  const [location, setLocation] = useState("");
  const [keyword, setKeyword] = useState("");
  const [resultLimit, setResultLimit] = useState<string>("10"); // Default to 10
  const [leads, setLeads] = useState<Lead[]>([]);
  const [status, setStatus] = useState<SearchStatus>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [fetchedCount, setFetchedCount] = useState(0);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Filters
  const [filterEmail, setFilterEmail] = useState<'all' | 'has_email' | 'no_email'>('all');
  const [filterWebsite, setFilterWebsite] = useState<'all' | 'has_website' | 'no_website'>('all');
  const [filterPreset, setFilterPreset] = useState<'all' | 'good_review_no_site'>('all');

  const filteredLeads = useMemo(() => {
    return leads.filter(lead => {
      // 1. Preset Filter (overrides others if active, or works in tandem? usually specific presets are exclusive or additive. Let's make it additive for now, but "Good Review + No Site" implies specific criteria)
      if (filterPreset === 'good_review_no_site') {
        const hasGoodReview = lead.rating >= 4.0;
        const hasNoWebsite = !lead.url && !lead.domain;
        if (!hasGoodReview || !hasNoWebsite) return false;
      }

      // 2. Email Filter
      if (filterEmail === 'has_email' && !lead.email) return false;
      if (filterEmail === 'no_email' && lead.email) return false;

      // 3. Website Filter
      if (filterWebsite === 'has_website' && (!lead.url && !lead.domain)) return false;
      if (filterWebsite === 'no_website' && (lead.url || lead.domain)) return false;

      return true;
    });
  }, [leads, filterEmail, filterWebsite, filterPreset]);

  // Fetch history on load
  useEffect(() => {
    fetchHistory();
  }, []);

  const fetchHistory = async () => {
    const { data, error } = await supabase
      .from('search_history')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10);

    if (data) {
      setHistory(data);
    }
  };

  const deleteHistory = async (historyId: string) => {
    // INSTANT UPDATE: Remove from UI immediately
    const deletedItem = history.find(h => h.id === historyId);
    setHistory(prev => prev.filter(h => h.id !== historyId));

    // Clear current leads if they were from this search
    if (deletedItem && keyword === deletedItem.keyword && location === deletedItem.location) {
      setLeads([]);
      setStatus('idle');
      setStatusMessage('');
    }

    try {
      // Delete search history (cascade will delete associated leads)
      const { error } = await supabase
        .from('search_history')
        .delete()
        .eq('id', historyId);

      if (error) {
        console.error('Failed to delete history:', error);
        alert('Failed to delete search history');
        // Rollback: restore item
        if (deletedItem) {
          setHistory(prev => [...prev, deletedItem].sort((a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          ));
        }
      } else {
        // Refresh history list
        fetchHistory();

        // Clear current leads if they were from this search
        const deletedItem = history.find(h => h.id === historyId);
        if (deletedItem && keyword === deletedItem.keyword && location === deletedItem.location) {
          setLeads([]);
          setStatus('idle');
          setStatusMessage('');
        }
      }
    } catch (error) {
      console.error('Error deleting history:', error);
      alert('Failed to delete search history');
    }
  };

  /**
   * Delays execution for specified milliseconds
   */
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  /**
   * Converts Google Place result to our Lead format
   */
  const placeToLead = (place: any, index: number): Lead => {
    const name = place.displayName?.text || place.name || "";

    const getComponent = (type: string) =>
      place.addressComponents?.find((c: any) => c.types?.includes(type))?.longText || "";

    const website = place.websiteUri || place.website || "";
    let domain = "";
    try {
      if (website) {
        domain = new URL(website).hostname;
      }
    } catch (e) {
      // ignore invalid urls
    }

    const googleProfile = place.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${place.id}`;

    // Country fallback detection
    let country = getComponent("country");
    const fullAddress = place.formattedAddress || place.formatted_address || "";

    if (!country && fullAddress) {
      // Try to grab the last part of the address as country
      const parts = fullAddress.split(',').map((p: string) => p.trim());
      if (parts.length > 0) {
        country = parts[parts.length - 1];
      }
    }

    return {
      companyName: name,
      phoneNumber: place.nationalPhoneNumber || place.formatted_phone_number || "—",
      email: place.email || "", // From scraper if available
      jobTitle: keyword,
      city: getComponent("locality") || getComponent("sublocality") || "",
      state: getComponent("administrative_area_level_1") || "",
      fullAddress: fullAddress,
      country: country || "",
      domain: domain,
      url: website,
      businessProfile: googleProfile,
      index: index + 1,
      rankGroup: "",
      rankAbsolute: 0,
      rating: place.rating || 0,
      ratingCount: place.userRatingCount || 0,
      latitude: place.location?.latitude || 0,
      longitude: place.location?.longitude || 0,
      isClaimed: false,
      placeId: place.id || "",
    };
  };

  /**
   * DEMO MODE: Generates sample data for testing UI
   */
  const generateDemoData = (count: number): Lead[] => {
    const demoBusinesses = [
      { name: "Acme Tech Solutions", type: "technology", domain: "acmetech.com" },
      { name: "City Dental Clinic", type: "healthcare", domain: "citydental.com" },
      { name: "Green Leaf Restaurant", type: "restaurant", domain: "greenleaf.com" },
      { name: "Metro Fitness Center", type: "fitness", domain: "metrofitness.com" },
      { name: "Prime Legal Services", type: "legal", domain: "primelegal.com" },
      { name: "Sunrise Bakery", type: "bakery", domain: "sunrisebakery.com" },
      { name: "Blue Ocean Marketing", type: "marketing", domain: "blueocean.com" },
      { name: "Summit Financial Advisors", type: "finance", domain: "summitfin.com" },
      { name: "Urban Design Studio", type: "design", domain: "urbandesign.com" },
      { name: "Harmony Spa & Wellness", type: "spa", domain: "harmonyspa.com" },
    ];

    const results: Lead[] = [];
    for (let i = 0; i < count; i++) {
      const business = demoBusinesses[i % demoBusinesses.length];
      const suffix = i >= 10 ? ` #${Math.floor(i / 10) + 1}` : "";
      const currentLoc = location || "New York";

      results.push({
        companyName: `${business.name}${suffix}`,
        phoneNumber: `+1 (555) ${String(100 + i).padStart(3, '0')}-${String(1000 + i).padStart(4, '0')}`,
        email: `contact@${business.domain}`,
        jobTitle: keyword || "Demo Keyword",
        city: currentLoc,
        state: "NY",
        fullAddress: `${100 + i} Main Street, ${currentLoc}, NY 10001, USA`,
        country: "USA",
        domain: business.domain,
        url: `https://www.${business.domain}`,
        businessProfile: `https://maps.google.com/?q=${encodeURIComponent(business.name)}`,
        index: i + 1,
        rankGroup: "Top 10",
        rankAbsolute: i + 1,
        rating: 4.5 + (i % 5) / 10,
        ratingCount: 10 + i * 5,
        latitude: 40.7128 + (i * 0.001),
        longitude: -74.0060 + (i * 0.001),
        isClaimed: i % 2 === 0,
        placeId: `ChIJ${i}DemoID`,
      });
    }
    return results;
  };

  /**
   * Main search function
   */
  const handleSearch = useCallback(async () => {
    if (keyword.toLowerCase() === "demo") {
      setStatus("loading");
      setStatusMessage("Generating demo data...");
      await delay(1000);
      const demoData = generateDemoData(resultLimit === "unlimited" ? 50 : parseInt(resultLimit));
      setLeads(demoData);
      setStatus("success");
      setStatusMessage(`Search complete: ${demoData.length} leads found (DEMO)`);
      return;
    }

    if (!location.trim() || !keyword.trim()) {
      setStatus("error");
      setStatusMessage("Please enter both location and keyword");
      return;
    }

    // Parse inputs for bulk search
    const locations = location.split(',').map(s => s.trim()).filter(s => s);
    const keywords = keyword.split(',').map(s => s.trim()).filter(s => s);

    setStatus("loading");
    setLeads([]);
    setFetchedCount(0);

    const targetCount = resultLimit === "unlimited" ? 10000 : parseInt(resultLimit);

    // Global map to track unique leads across ALL bulk searches
    const globalUniqueLeads = new Map<string, Lead>();
    const totalOperations = locations.length * keywords.length;
    let completedOperations = 0;

    try {
      // Helper to perform a single query search

      // Helper to perform a single query search (with pagination)
      const performSearch = async (searchQuery: string, maxItems: number): Promise<Lead[]> => {
        let queryLeads: Lead[] = [];
        let pageToken: string | null = null;
        let keepFetching = true;

        while (keepFetching && queryLeads.length < maxItems) {
          const params = new URLSearchParams();
          params.set('query', searchQuery);

          if (pageToken) {
            params.set('pagetoken', pageToken);
            await delay(2000);
          }

          const funcUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/places-search?${params.toString()}`;
          const response = await fetch(funcUrl, {
            headers: { 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
          });

          if (!response.ok) throw new Error(`API request failed: ${response.status}`);

          const data = await response.json();

          if (!data.places || data.places.length === 0) {
            keepFetching = false;
            break;
          }

          const newLeads = data.places.map((place: any, idx: number) =>
            placeToLead(place, queryLeads.length + idx)
          );

          queryLeads = [...queryLeads, ...newLeads];

          if (data.nextPageToken && queryLeads.length < maxItems) {
            pageToken = data.nextPageToken;
          } else {
            keepFetching = false;
          }
        }
        return queryLeads;
      };

      // Loop through all combinations
      for (const loc of locations) {
        for (const kw of keywords) {
          completedOperations++;
          const progressPrefix = `(${completedOperations}/${totalOperations}) [${kw} in ${loc}]`;

          setStatusMessage(`${progressPrefix} Searching...`);

          // 1. Initial Search - Increased depth to find lower ranked businesses
          let initialLeads = await performSearch(`${kw} in ${loc}`, 120);

          // STRICT FILTER: Enforce Location Relevance
          // Unintended results (e.g. India/USA for a Tunisia search) happen when Google fuzzy matches.
          // We fix this by parsing the user's input country and enforcing it.

          let targetCountry = "";
          const locParts = loc.split(",");
          // Assume the last part is the country if the user typed "City, Country"
          if (locParts.length > 1) {
            targetCountry = locParts[locParts.length - 1].trim();
            console.log(`Target Country Identified from Input: ${targetCountry}`);
          }

          if (initialLeads.length > 0) {
            // Also calculate dominant country as a backup (if user didn't type country)
            const countryCounts: { [key: string]: number } = {};
            initialLeads.forEach(l => {
              if (l.country) countryCounts[l.country] = (countryCounts[l.country] || 0) + 1;
            });
            const keys = Object.keys(countryCounts);
            const dominantCountry = keys.length > 0 ? keys.reduce((a, b) => countryCounts[a] > countryCounts[b] ? a : b) : "";

            // Prefer the user's explicit country. If not found, use the dominant one.
            const filterKey = targetCountry || dominantCountry;

            if (filterKey) {
              console.log(`Applying strict country filter: ${filterKey}`);

              initialLeads = initialLeads.filter(l => {
                // 1. If we have NO official country data, check the address text manually.
                // This saves "MK Optic" if it has no country field but says "Ariana, Tunisia"
                if (!l.country) {
                  const addressLower = l.fullAddress.toLowerCase();
                  // Match either the full filter key (Tunisia) or the specific location keyword (Ariana)
                  return addressLower.includes(filterKey.toLowerCase()) || addressLower.includes(loc.split(',')[0].trim().toLowerCase());
                }

                // 2. If we DO have a country, it MUST match.
                // Case-insensitive comparison: "Tunisia" == "tunisia"
                if (l.country.toLowerCase().trim() === filterKey.toLowerCase().trim()) return true;

                // 3. Last chance: Check if the address text contains the filter key override.
                // Sometimes google says Country="US" for a business that is actually in Tunisia (rare map bugs).
                if (l.fullAddress.toLowerCase().includes(filterKey.toLowerCase())) return true;

                // 4. Otherwise, it is TRASH (India, US, etc).
                return false;
              });
            }
          }



          // Add to current batch map for deep search context, but checks against global
          const currentBatchLeads: Lead[] = [];

          initialLeads.forEach(l => {
            if (!globalUniqueLeads.has(l.placeId)) {
              l.index = globalUniqueLeads.size + 1;
              globalUniqueLeads.set(l.placeId, l);
              currentBatchLeads.push(l);
            }
          });

          // Update UI with new findings immediately
          setLeads(Array.from(globalUniqueLeads.values()));
          setFetchedCount(globalUniqueLeads.size);

          // 2. Deep Search Logic (per keyword/location pair)
          // 2. Deep Search Logic (per keyword/location pair)
          if (resultLimit === "unlimited" && currentBatchLeads.length > 0) {
            setStatusMessage(`${progressPrefix} Deep Search: Initializing Massive Scan...`);

            // Strategy 1: Geographic (Zips + Directions)
            const zipCodes = new Set<string>();
            currentBatchLeads.forEach(lead => {
              const match = lead.fullAddress.match(/\b\d{4,6}\b/);
              if (match) zipCodes.add(match[0]);
            });
            const geoAreas = Array.from(zipCodes);
            const directions = ["North", "South", "East", "West", "Central", "Downtown"];
            geoAreas.push(...directions);

            // Strategy 2: Alphabetical & Numeric (A-Z, 0-9) - To find businesses by name
            // "Optician A", "Optician B", etc.
            const alphaNumeric = [];
            for (let i = 0; i < 26; i++) alphaNumeric.push(String.fromCharCode(97 + i)); // a-z
            for (let i = 0; i < 10; i++) alphaNumeric.push(String(i)); // 0-9

            // Combine limits? user said "1000 leads".
            // We prioritize Alphabetical for volume, Geo for density.
            // Let's do Alphabetical FIRST as it's often more productive for "All leads in Country".

            const strategies = [
              ...alphaNumeric.map(char => ({ type: 'alpha', val: char })),
              ...geoAreas.map(area => ({ type: 'geo', val: area }))
            ];

            let deepIndex = 0;
            for (const strategy of strategies) {
              deepIndex++;
              // Show detailed progress
              const percent = Math.round((deepIndex / strategies.length) * 100);
              setStatusMessage(`${progressPrefix} Deep Scan ${percent}%: Checking "${strategy.val}"...`);

              // Construct Query
              let areaQuery = "";
              if (strategy.type === 'alpha') {
                // "Optician a in Ariana"
                areaQuery = `${kw} ${strategy.val} in ${loc}`;
              } else {
                // "Optician in Ariana North"
                areaQuery = /^\d+$/.test(strategy.val) ? `${kw} in ${loc} ${strategy.val}` : `${strategy.val} ${kw} in ${loc}`;
              }

              // Perform Search (limit 60 per sub-query is fine, we have many queries now)
              let areaLeads = await performSearch(areaQuery, 60);

              // ---------------------------------------------------------
              // APPLY STRICT FILTER 2.0 (Same as initial search)
              // ---------------------------------------------------------
              if (areaLeads.length > 0) {
                const normalize = (s: string) => s.toLowerCase().trim();
                const searchLoc = normalize(loc);

                let explicitCountry = "";
                const locParts = loc.split(",");
                if (locParts.length > 1) {
                  explicitCountry = normalize(locParts[locParts.length - 1]);
                }

                areaLeads = areaLeads.filter(lead => {
                  const address = normalize(lead.fullAddress);
                  const country = normalize(lead.country);

                  // Rule A: Country Explicit Mismatch
                  if (explicitCountry && country && country !== explicitCountry) {
                    if (!address.includes(explicitCountry)) return false;
                  }

                  // Rule B: Address Match
                  const searchTerms = searchLoc.split(',').map(s => s.trim()).filter(s => s);
                  const hasLocationMatch = searchTerms.some(term => address.includes(term));

                  return hasLocationMatch;
                });
              }
              // ---------------------------------------------------------

              areaLeads.forEach(lead => {
                if (!globalUniqueLeads.has(lead.placeId)) {
                  lead.index = globalUniqueLeads.size + 1;
                  globalUniqueLeads.set(lead.placeId, lead);
                  currentBatchLeads.push(lead);
                }
              });

              setLeads(Array.from(globalUniqueLeads.values()));
              setFetchedCount(globalUniqueLeads.size);

              // Small delay to be nice to API
              await delay(500);
            }
          }

          // Save batch to DB
          if (currentBatchLeads.length > 0) {
            setStatusMessage(`${progressPrefix} Saving ${currentBatchLeads.length} new leads...`);

            const { data: historyData, error: historyError } = await supabase
              .from('search_history')
              .insert({
                keyword: kw,
                location: loc,
                result_count: currentBatchLeads.length,
                user_id: user?.id
              })
              .select()
              .single();

            if (!historyError && historyData) {
              const searchId = historyData.id;
              const leadsToInsert = currentBatchLeads.map(lead => ({
                search_id: searchId,
                company_name: lead.companyName,
                phone_number: lead.phoneNumber,
                email: lead.email,
                job_title: lead.jobTitle,
                city: lead.city,
                state: lead.state,
                full_address: lead.fullAddress,
                country: lead.country,
                domain: lead.domain,
                url: lead.url,
                business_profile: lead.businessProfile,
                google_rate: lead.rating,
                rating_count: lead.ratingCount,
                latitude: lead.latitude,
                longitude: lead.longitude,
                place_id: lead.placeId,
                user_id: user?.id
              }));

              await supabase.from('leads').insert(leadsToInsert);
            }
          }
        }
      }

      setStatus("success");
      setStatusMessage(`Bulk Search complete: ${globalUniqueLeads.size} total leads found.`);
      fetchHistory();





    } catch (error) {
      console.error("Search error:", error);
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "An error occurred during search");
    }
  }, [location, keyword, resultLimit]);

  /**
   * Load Search from DB History
   */
  const loadFromHistory = async (item: SearchHistoryItem) => {
    setKeyword(item.keyword);
    setLocation(item.location);
    setStatus("loading");
    setStatusMessage("Loading saved results from database...");

    try {
      // Fetch leads linked to this search ID
      const { data: savedLeads, error } = await supabase
        .from('leads')
        .select('*')
        .eq('search_id', item.id);

      if (error) throw error;

      if (!savedLeads || savedLeads.length === 0) {
        setStatus("error");
        setStatusMessage("No saved leads found for this search. Try searching again.");
        return;
      }

      // Convert DB rows (snake_case) to Frontend objects (camelCase)
      const formattedLeads: Lead[] = savedLeads.map((row: any, index: number) => ({
        companyName: row.company_name,
        phoneNumber: row.phone_number,
        email: row.email,
        jobTitle: row.job_title,
        city: row.city,
        state: row.state,
        fullAddress: row.full_address,
        country: row.country,
        domain: row.domain,
        url: row.url,
        businessProfile: row.business_profile,
        index: index + 1,
        rankGroup: "",
        rankAbsolute: 0,
        rating: row.google_rate,
        ratingCount: row.rating_count,
        latitude: row.latitude,
        longitude: row.longitude,
        isClaimed: false,
        placeId: row.place_id,
      }));

      setLeads(formattedLeads);
      setFetchedCount(formattedLeads.length);
      setStatus("success");
      setStatusMessage(`Loaded ${formattedLeads.length} leads from history.`);

    } catch (err) {
      console.error("Load history error:", err);
      setStatus("error");
      setStatusMessage("Failed to load history.");
    }
  };

  /**
   * Exports leads to CSV file
   */
  const handleDownload = useCallback(() => {
    if (filteredLeads.length === 0) return;

    const headers = [
      "Company Name", "Phone Number", "Email", "Job Title",
      "City", "State", "Full Address", "Country", "domain", "url",
      "Business Profile",
      "index", "rankGroup", "rankAbsolute", "rating", "ratingCount", "latitude",
      "longitude", "isClaimed", "placeId"
    ];

    const rows = filteredLeads.map(lead => [
      lead.companyName,
      lead.phoneNumber,
      lead.email,
      lead.jobTitle,
      lead.city,
      lead.state,
      lead.fullAddress,
      lead.country,
      lead.domain,
      lead.url,
      lead.businessProfile,
      lead.index,
      lead.rankGroup,
      lead.rankAbsolute,
      lead.rating,
      lead.ratingCount,
      lead.latitude,
      lead.longitude,
      lead.isClaimed ? "Yes" : "No",
      lead.placeId
    ]);

    const escapeCSV = (value: string | number): string => {
      const stringValue = String(value);
      if (stringValue.includes(",") || stringValue.includes('"') || stringValue.includes("\n")) {
        return `"${stringValue.replace(/"/g, '""')}"`;
      }
      return stringValue;
    };

    const csvContent = [
      headers.join(","),
      ...rows.map(row => row.map(escapeCSV).join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const safeKeyword = keyword.toLowerCase().replace(/[^a-z0-9]/g, "_");
    const safeLocation = location.toLowerCase().replace(/[^a-z0-9]/g, "_");
    link.href = url;
    link.download = `${safeKeyword}_${safeLocation}_leads.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [filteredLeads, keyword, location]);

  return (
    <div className="p-6 md:p-8 lg:p-12 transition-colors duration-300">
      <div className="max-w-[1600px] mx-auto space-y-8">
        <header>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            Lead Search
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-2 text-lg">
            Find and export verified business leads in seconds.
          </p>
        </header>

        {/* Responsive Grid Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-8">

          {/* Main Search Area */}
          <div className="xl:col-span-3 space-y-8">
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-6 md:p-8 shadow-sm hover:shadow-md transition-shadow duration-300">
              <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-end">
                <div className="flex-1 w-full space-y-2">
                  <label className="block text-sm font-medium text-foreground">Location</label>
                  <input
                    type="text"
                    className="input-field w-full"
                    placeholder="City, area... (comma separated)"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    disabled={status === "loading"}
                  />
                </div>
                <div className="flex-1 w-full space-y-2">
                  <label className="block text-sm font-medium text-foreground">Keyword</label>
                  <input
                    type="text"
                    className="input-field w-full"
                    placeholder="e.g. dentists (comma separated)"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    disabled={status === "loading"}
                  />
                </div>
                <div className="w-full md:w-32 space-y-2">
                  <label className="block text-sm font-medium text-foreground">Limit</label>
                  <select
                    className="input-field w-full"
                    value={resultLimit}
                    onChange={(e) => setResultLimit(e.target.value)}
                    disabled={status === "loading"}
                  >
                    <option value="10">10</option>
                    <option value="20">20</option>
                    <option value="50">50</option>
                    <option value="100">100</option>
                    <option value="unlimited">Unlimited</option>
                  </select>
                </div>
                <button
                  className="btn-primary w-full md:w-auto px-6 py-2.5 h-[42px] flex items-center justify-center gap-2 mt-2 md:mt-0"
                  onClick={handleSearch}
                  disabled={status === "loading"}
                >
                  {status === "loading" ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  {status === "loading" ? "Searching..." : "Search"}
                </button>
              </div>

              {statusMessage && (
                <div className="mt-4 flex items-center gap-2 flex-wrap">
                  {status === "loading" && (
                    <span className="status-badge-loading">
                      <Loader2 className="w-3 h-3 animate-spin mr-1" />
                      {fetchedCount > 0 ? `${fetchedCount} leads` : "Loading..."}
                    </span>
                  )}
                  {status === "success" && (
                    <span className="status-badge-success">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Complete
                    </span>
                  )}
                  {status === "error" && (
                    <span className="status-badge-error">
                      <AlertCircle className="w-3 h-3 mr-1" />
                      Error
                    </span>
                  )}
                  <span className="text-sm text-muted-foreground">{statusMessage}</span>
                </div>
              )}
            </div>

            {/* Results Table */}
            {leads.length > 0 && (
              <div className={`bg-card border border-border rounded-lg shadow-sm transition-all duration-300 ${isFullscreen ? 'fixed inset-4 z-50 flex flex-col' : 'relative overflow-hidden'}`}>
                <div className="flex items-center justify-between p-4 border-b border-border flex-wrap gap-2 bg-card">
                  <span className="text-sm text-muted-foreground font-medium">
                    {filteredLeads.length} leads found {filteredLeads.length !== leads.length && `(filtered from ${leads.length})`}
                  </span>
                  <div className="flex items-center gap-2">
                    {/* Filters */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button className="btn-outline flex items-center gap-2 text-sm bg-background hover:bg-muted">
                          <Filter className="w-4 h-4" />
                          Filters
                          {(filterEmail !== 'all' || filterWebsite !== 'all' || filterPreset !== 'all') && (
                            <span className="flex h-2 w-2 rounded-full bg-primary" />
                          )}
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuLabel>Filter Leads</DropdownMenuLabel>
                        <DropdownMenuSeparator />

                        <div className="p-2 space-y-4">
                          <div className="space-y-1.5">
                            <label className="text-xs font-medium text-muted-foreground">Smart Filters</label>
                            <select
                              className="w-full text-sm border rounded px-2 py-1.5 bg-background focus:ring-1 focus:ring-primary"
                              value={filterPreset}
                              onChange={(e) => {
                                setFilterPreset(e.target.value as any);
                                if (e.target.value !== 'all') {
                                  setFilterEmail('all');
                                  setFilterWebsite('all');
                                }
                              }}
                            >
                              <option value="all">None</option>
                              <option value="good_review_no_site">Good Review + No Site</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-medium text-muted-foreground">Email</label>
                            <select
                              value={filterEmail}
                              onChange={(e) => setFilterEmail(e.target.value as any)}
                              disabled={filterPreset !== 'all'}
                              className={`w-full text-sm border rounded px-2 py-1.5 bg-background focus:ring-1 focus:ring-primary ${filterPreset !== 'all' ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                              <option value="all">All</option>
                              <option value="has_email">Has Email</option>
                              <option value="no_email">No Email</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-medium text-muted-foreground">Website</label>
                            <select
                              value={filterWebsite}
                              onChange={(e) => setFilterWebsite(e.target.value as any)}
                              disabled={filterPreset !== 'all'}
                              className={`w-full text-sm border rounded px-2 py-1.5 bg-background focus:ring-1 focus:ring-primary ${filterPreset !== 'all' ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                              <option value="all">All</option>
                              <option value="has_website">Have Website</option>
                              <option value="no_website">No Website</option>
                            </select>
                          </div>
                        </div>

                        {(filterEmail !== 'all' || filterWebsite !== 'all' || filterPreset !== 'all') && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="justify-center text-center text-primary cursor-pointer focus:text-primary focus:bg-primary/10"
                              onSelect={() => {
                                setFilterEmail('all');
                                setFilterWebsite('all');
                                setFilterPreset('all');
                              }}
                            >
                              Reset Filters
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <button
                      className="btn-outline flex items-center gap-2 text-sm"
                      onClick={() => setIsFullscreen(!isFullscreen)}
                      title={isFullscreen ? "Exit Fullscreen" : "View Fullscreen"}
                    >
                      {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                      {isFullscreen ? "Exit" : "Expand"}
                    </button>
                    <button
                      className="btn-success flex items-center gap-2 text-sm"
                      onClick={handleDownload}
                    >
                      <Download className="w-4 h-4" />
                      CSV
                    </button>
                  </div>
                </div>
                <div className={`overflow-x-auto ${isFullscreen ? 'flex-1' : ''}`}>
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-primary text-primary-foreground">
                        <th className="px-4 py-3 text-left font-bold min-w-[200px] whitespace-nowrap border-b border-primary/20">Company Name</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[140px] whitespace-nowrap border-b border-primary/20">Phone Number</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[200px] whitespace-nowrap border-b border-primary/20">Email</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[120px] whitespace-nowrap border-b border-primary/20">Job Title</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[120px] whitespace-nowrap border-b border-primary/20">City</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">State</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[250px] whitespace-nowrap border-b border-primary/20">Full Address</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">Country</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[150px] whitespace-nowrap border-b border-primary/20">domain</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[200px] whitespace-nowrap border-b border-primary/20">url</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[200px] whitespace-nowrap border-b border-primary/20">Business Profile</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[80px] whitespace-nowrap border-b border-primary/20">index</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">rankGroup</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">rankAbsolute</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[80px] whitespace-nowrap border-b border-primary/20">rating</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">ratingCount</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">latitude</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">longitude</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[100px] whitespace-nowrap border-b border-primary/20">isClaimed</th>
                        <th className="px-4 py-3 text-left font-bold min-w-[150px] whitespace-nowrap border-b border-primary/20">placeId</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredLeads.map((lead, index) => (
                        <tr key={index} className="hover:bg-muted/50 transition-colors">
                          <td className="px-4 py-3 whitespace-nowrap font-medium">{lead.companyName}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.phoneNumber}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.email}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.jobTitle}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.city}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.state}</td>
                          <td className="px-4 py-3 whitespace-nowrap max-w-xs truncate" title={lead.fullAddress}>{lead.fullAddress}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.country}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.domain}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-xs max-w-[150px] truncate">
                            {lead.url && (
                              <a href={lead.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                                {lead.url}
                              </a>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-xs max-w-[150px] truncate">
                            {lead.businessProfile && (
                              <a href={lead.businessProfile} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                                View Profile
                              </a>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.index}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.rankGroup}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.rankAbsolute}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.rating}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.ratingCount}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.latitude.toFixed(4)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.longitude.toFixed(4)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{lead.isClaimed ? "Yes" : "No"}</td>
                          <td className="px-4 py-3 whitespace-nowrap font-mono text-xs">{lead.placeId}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Empty State */}
            {status === "idle" && leads.length === 0 && (
              <div className="text-center py-16 text-muted-foreground">
                <Search className="w-12 h-12 mx-auto mb-4 opacity-30" />
                <p>Enter a location and keyword to search</p>
              </div>
            )}
          </div>

          {/* Sidebar - Recent Searches */}
          <div className="lg:col-span-1">
            <div className="bg-card border border-border rounded-lg p-4 shadow-sm h-full">
              <div className="flex items-center gap-2 mb-4">
                <History className="w-5 h-5 text-primary" />
                <h2 className="font-semibold text-foreground">Recent Searches</h2>
              </div>

              <div className="space-y-3">
                {history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No recent searches</p>
                ) : (
                  history.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => loadFromHistory(item)}
                      className="p-3 bg-muted/50 rounded-md hover:bg-muted cursor-pointer transition-colors group relative"
                    >
                      <div className="flex justify-between items-start mb-1">
                        <span className="font-medium text-sm text-foreground">{item.keyword}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(item.created_at).toLocaleDateString()}
                          </span>

                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <button
                                onClick={(e) => { e.stopPropagation(); }}
                                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-red-100 dark:hover:bg-red-900 rounded"
                                title="Delete search history"
                              >
                                <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
                              </button>
                            </AlertDialogTrigger>
                            <AlertDialogContent onClick={(e) => e.stopPropagation()}>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Search History?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  This will permanently delete this search history and all {item.result_count} associated leads. This action cannot be undone.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel onClick={(e) => e.stopPropagation()}>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteHistory(item.id);
                                  }}
                                  className="bg-red-600 hover:bg-red-700"
                                >
                                  Delete
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {item.location} • {item.result_count} results
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};

export default Index;
