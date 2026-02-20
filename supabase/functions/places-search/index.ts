import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

/**
 * Google Places API Proxy Edge Function (Upgraded)
 * 
 * Uses Google Places API (New) for better data (Phone, Website).
 * Includes an "Email Scraper" that visits the business website to find contact info.
 */

const corsHeaders = {
  // Restrict to localhost for development
  // TODO: Change to your production domain before deploying
  'Access-Control-Allow-Origin': 'http://localhost:8080',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Helper: Scrape email from a website
async function scrapeEmail(url: string): Promise<string> {
  if (!url) return "";
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000); // 2s timeout per site

    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LeadSpotter/1.0)" }
    });
    clearTimeout(timeout);

    if (!res.ok) return "";

    const text = await res.text();
    // Simple regex for email - looks for "something@domain.com"
    // We filter out common false positives like "sentry@", "noreply@", image extensions, etc.
    const emailRegex = /([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/gi;
    const matches = text.match(emailRegex);

    if (!matches) return "";

    // Filter and pick the best candidate
    const cleanMatches = matches.filter(e => {
      e = e.toLowerCase();
      return !e.includes(".png") &&
        !e.includes(".jpg") &&
        !e.includes("sentry") &&
        !e.includes("noreply") &&
        !e.includes("domain.com") &&
        !e.includes("u00") &&
        e.length < 50;
    });

    return cleanMatches[0] || ""; // Return first valid email found
  } catch (err) {
    return ""; // Ignore errors, just return empty
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const GOOGLE_API_KEY = Deno.env.get('GOOGLE_PLACES_API_KEY');
    if (!GOOGLE_API_KEY) throw new Error('Google Places API key not configured');

    const { searchParams } = new URL(req.url);
    const query = searchParams.get('query');
    const pageToken = searchParams.get('pagetoken');

    if (!query) throw new Error('Query parameter is required');

    console.log(`Searching (v1) for: ${query} (Token: ${pageToken ? 'Yes' : 'No'})`);

    // Call Google Places API (New) - Search Text
    const apiUrl = `https://places.googleapis.com/v1/places:searchText`;

    // Request specific fields for "Lead Generation"
    const fieldMask = "places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.id,places.addressComponents,places.rating,places.userRatingCount,places.location,places.googleMapsUri,nextPageToken";

    const requestBody: any = {
      textQuery: query,
      pageSize: 20, // Increased to Google's Max of 20
    };

    if (pageToken) {
      requestBody.pageToken = pageToken;
    }

    const googleRes = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_API_KEY,
        "X-Goog-FieldMask": fieldMask
      },
      body: JSON.stringify(requestBody)
    });

    const googleData = await googleRes.json();
    let places = googleData.places || [];
    const nextPageToken = googleData.nextPageToken || null;

    console.log(`Found ${places.length} places. Starting enrichment...`);

    // Enrich with Email Scraping (Parallel)
    const enrichedPlaces = await Promise.all(places.map(async (place: any) => {
      let email = "";
      // If website exists, try to find email on it
      if (place.websiteUri) {
        email = await scrapeEmail(place.websiteUri);
      }

      return {
        ...place,
        email: email // Add the found email to the result
      };
    }));

    return new Response(
      JSON.stringify({
        places: enrichedPlaces,
        nextPageToken: nextPageToken, // Return the token for frontend pagination
        status: "OK"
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
