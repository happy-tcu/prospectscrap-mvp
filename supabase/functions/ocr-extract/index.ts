import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const openrouterApiKey = Deno.env.get('OPENROUTER_API_KEY');
const supabaseUrl = Deno.env.get('SUPABASE_URL');
const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
// Primary model first; OpenRouter falls through the list if one is retired or down.
// (google/gemini-2.5-flash was retired by OpenRouter in late 2026 and started 404ing.)
const OCR_MODELS = ['google/gemini-3.5-flash', '~google/gemini-flash-latest', 'openai/gpt-4.1-mini'];

const BASE_CORS_HEADERS = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};

const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'http://localhost:8080',
  'http://localhost:5173',
]);

const TRYCLOUDFLARE_REGEX = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;

function envAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGIN') || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
  );
}

function resolveCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || req.headers.get('origin') || '';
  const envOrigins = envAllowedOrigins();
  const allowed =
    (origin && STATIC_ALLOWED_ORIGINS.has(origin)) ||
    (origin && envOrigins.has(origin)) ||
    (origin && TRYCLOUDFLARE_REGEX.test(origin));

  if (allowed) {
    return { ...BASE_CORS_HEADERS, 'Access-Control-Allow-Origin': origin };
  }
  return { ...BASE_CORS_HEADERS };
}

interface ContactData {
  full_name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  address_line: string;
  city: string;
  state_region: string;
  postal_code: string;
  country: string;
  notes: string;
  source_user: string;
  card_type: string;
  // New organization fields
  event_name?: string;
  school_name?: string;
  event_date?: string;
  batch_id?: string;
  // Prospect card specific fields
  gender?: string;
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  preferred_first_name?: string;
  date_of_birth?: string;
  email_confirmation?: string;
  country_of_citizenship?: string;
  current_school?: string;
  year_entering_university?: string;
  entry_status?: string;
}

function jsonResponse(body: unknown, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Resolves the signed-in user from a JWT. Returns null for missing/invalid
// tokens and for the public anon key (which has no user), so callers fail closed.
async function resolveUserId(jwt: string): Promise<string | null> {
  if (!jwt || !supabaseUrl || !supabaseServiceRoleKey) return null;
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data?.user) return null;
  return data.user.id;
}

async function checkRateLimit(userId: string): Promise<{ allowed: boolean; reason?: string }> {
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    console.log('Rate limit: service role env missing, skipping');
    return { allowed: true };
  }
  try {
    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const now = new Date();
    // Rolling 60s window bucket rounded to current minute start
    const windowStart = new Date(Math.floor(now.getTime() / 60000) * 60000).toISOString();

    // Atomic upsert via RPC-like pattern: try insert; on conflict, increment.
    // Use PostgREST upsert with on_conflict and return representation.
    const { data: existing, error: selErr } = await supabase
      .from('rate_limits')
      .select('count')
      .eq('user_id', userId)
      .eq('window_start', windowStart)
      .maybeSingle();

    if (selErr) {
      if ((selErr as any).code === '42P01') {
        console.log('Rate limit: rate_limits table missing, skipping');
        return { allowed: true };
      }
      console.log('Rate limit: select error, skipping', selErr.message);
      return { allowed: true };
    }

    const nextCount = (existing?.count ?? 0) + 1;
    if (nextCount > 60) {
      return { allowed: false };
    }

    const { error: upErr } = await supabase
      .from('rate_limits')
      .upsert(
        { user_id: userId, window_start: windowStart, count: nextCount },
        { onConflict: 'user_id,window_start' }
      );

    if (upErr) {
      if ((upErr as any).code === '42P01') {
        console.log('Rate limit: rate_limits table missing on upsert, skipping');
        return { allowed: true };
      }
      console.log('Rate limit: upsert error, skipping', upErr.message);
      return { allowed: true };
    }

    return { allowed: true };
  } catch (e: any) {
    console.log('Rate limit: unexpected error, skipping', e?.message);
    return { allowed: true };
  }
}

serve(async (req) => {
  const corsHeaders = resolveCorsHeaders(req);

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Validate API key at startup
    if (!openrouterApiKey) {
      console.error('OPENROUTER_API_KEY is not configured');
      return jsonResponse({ error: 'OPENROUTER_API_KEY not configured', code: 'missing_api_key' }, 500, corsHeaders);
    }

    console.log('OCR request received, method:', req.method);

    // Require a signed-in user. The anon key is public, so without this anyone
    // could call OCR and spend OpenRouter credits.
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    const jwt = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const userId = await resolveUserId(jwt);
    if (!userId) {
      return jsonResponse({ error: 'Sign in required.', code: 'unauthorized' }, 401, corsHeaders);
    }

    // Per-user rate limit. Best-effort on storage errors; auth above is not.
    const rl = await checkRateLimit(userId);
    if (!rl.allowed) {
      return jsonResponse(
        { error: 'Rate limit: 60 OCR calls per minute. Please slow down.', code: 'rate_limited' },
        429,
        corsHeaders
      );
    }

    let formData;
    try {
      formData = await req.formData();
    } catch (formError) {
      console.error('Form data parsing error:', formError);
      return jsonResponse({ error: 'Invalid form data', code: 'invalid_form_data' }, 400, corsHeaders);
    }

    const imageFile = formData.get('image') as File;
    const sourceUser = (formData.get('source_user') as string) || '';
    const cardType = (formData.get('card_type') as string) || 'auto';
    const eventName = (formData.get('event_name') as string) || '';
    const schoolName = (formData.get('school_name') as string) || '';
    const eventDate = (formData.get('event_date') as string) || '';
    const batchId = (formData.get('batch_id') as string) || '';

    if (!imageFile) {
      return jsonResponse({ error: 'No file provided', code: 'no_file' }, 400, corsHeaders);
    }

    console.log(`Processing OCR request for file: ${imageFile.name}, size: ${imageFile.size}, type: ${imageFile.type}`);

    // Reject PDFs — frontend is responsible for converting to images.
    if (imageFile.type === 'application/pdf') {
      return jsonResponse(
        { error: 'PDF must be converted to images client-side', code: 'pdf_not_supported' },
        400,
        corsHeaders
      );
    }

    // Base64-encode the image in chunks (safe for large images).
    const arrayBuffer = await imageFile.arrayBuffer();
    const uint8Array = new Uint8Array(arrayBuffer);
    let binaryString = '';
    const chunkSize = 0x8000; // 32KB chunks
    for (let i = 0; i < uint8Array.length; i += chunkSize) {
      const chunk = uint8Array.subarray(i, i + chunkSize);
      binaryString += String.fromCharCode(...chunk);
    }
    const base64Image = btoa(binaryString);
    const mimeType = imageFile.type || 'image/jpeg';

    const result = await processImageWithOpenRouter(
      base64Image,
      mimeType,
      cardType,
      sourceUser,
      eventName,
      schoolName,
      eventDate,
      batchId
    );

    return jsonResponse(result, 200, corsHeaders);
  } catch (error: any) {
    console.error('Error in OCR extraction:', error);
    // If the error already carries a status/code (thrown from processImageWithAnthropic), respect it.
    const status = error?.status && Number.isInteger(error.status) ? error.status : 500;
    const code = error?.code || 'ocr_failed';
    return jsonResponse(
      {
        error: error?.message || 'OCR extraction failed',
        code,
      },
      status,
      corsHeaders
    );
  }
});

// Helper function to process image with OpenRouter (Mistral vision)
async function processImageWithOpenRouter(
  base64Image: string,
  mimeType: string,
  cardType: string,
  sourceUser: string,
  eventName: string,
  schoolName: string,
  eventDate: string,
  batchId: string
) {
  const systemPrompt = `You are an intelligent card OCR system that can detect and extract information from both business cards and prospect cards (university application forms). First determine the card type, then extract and parse accordingly.

CARD TYPE DETECTION:
- Business Card: Contains business information like company name, job title, professional contact details
- Prospect Card: Contains personal/educational information like gender checkboxes, date of birth, school information, university entry details

IMPORTANT: If any text is in a language other than English, translate it to English while preserving the original meaning.

Return your response as a JSON object with:
1. "raw_text": The complete text you can see on the card
2. "card_type": Either "business_card" or "prospect_card" (auto-detected)
3. "parsed": An object with fields based on card type:

FOR BUSINESS CARDS:
   - card_type: "business_card"
   - full_name: person's name
   - title: job title/position
   - company: company/organization name
   - email: email address
   - phone: phone number
   - address_line: street address
   - city: city name
   - state_region: state/province/region
   - postal_code: zip/postal code
   - country: country
   - notes: any additional information
   - source_user: (leave empty)

FOR PROSPECT CARDS:
   - card_type: "prospect_card"
   - gender: "Male" or "Female" (from checkbox)
   - first_name: first/given name
   - middle_name: middle name
   - last_name: last/family name
   - preferred_first_name: preferred name or nickname
   - date_of_birth: birth date (YYYY-MM-DD format if possible)
   - email: primary email address
   - email_confirmation: confirmation email (if different)
   - country_of_citizenship: country of citizenship (only if the card asks for citizenship; never infer it from the address)
   - phone: phone number, if present
   - address_line: home/mailing street address, if the card has an address section
   - city: city of that address
   - state_region: state/province of that address
   - postal_code: ZIP/postal code of that address
   - country: country of that address (e.g. "Austria"); fill this whenever an address country is written
   - current_school: current school name
   - year_entering_university: intended university entry year
   - entry_status: "First Year" or "Transfer"
   - notes: any additional information
   - source_user: (leave empty)
   - full_name: concatenated first + middle + last name for compatibility

4. "detected_language": The primary language detected
5. "translations_made": true/false - whether translations were performed

${cardType !== 'auto' ? `USER SPECIFIED CARD TYPE: ${cardType === 'business_card' ? 'Business Card' : 'Prospect Card'} - prioritize this type unless clearly incorrect.` : ''}

Be conservative - only extract information you're confident about. Use empty strings for missing fields.

Respond with ONLY the JSON object — no prose, no markdown fences.`;

  const userText =
    "Please analyze this image and determine if it's a business card or prospect card, then extract and parse the information accordingly. Respond with ONLY the JSON object.";

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${openrouterApiKey!}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://prospectscrap.app',
      'X-Title': 'Prospect Scrap OCR',
    },
    body: JSON.stringify({
      models: OCR_MODELS,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: userText },
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType};base64,${base64Image}` },
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('OpenRouter API error:', response.status, errorText);

    let code = 'openrouter_error';
    let message = `OpenRouter API error: ${response.status}`;
    if (response.status === 401) {
      code = 'invalid_api_key';
      message = 'Invalid OPENROUTER_API_KEY';
    } else if (response.status === 429) {
      code = 'rate_limited';
      message = 'OpenRouter rate limit exceeded — please retry shortly';
    } else if (response.status >= 500) {
      code = 'openrouter_upstream';
      message = 'OpenRouter service error — please retry';
    }

    const err: any = new Error(message);
    err.status = response.status === 401 || response.status === 429 ? response.status : 502;
    err.code = code;
    throw err;
  }

  const data = await response.json();
  const aiResponse: string = data?.choices?.[0]?.message?.content ?? '';
  console.log('OpenRouter raw response:', aiResponse);

  // Parse the JSON response
  let parsedResponse: any;
  try {
    parsedResponse = JSON.parse(aiResponse);
  } catch (_parseError) {
    console.error('Failed to parse AI response as JSON:', aiResponse);
    const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsedResponse = JSON.parse(jsonMatch[0]);
      } catch (e) {
        const err: any = new Error('Could not parse model response as JSON');
        err.status = 502;
        err.code = 'parse_error';
        throw err;
      }
    } else {
      const err: any = new Error('Could not parse model response as JSON');
      err.status = 502;
      err.code = 'parse_error';
      throw err;
    }
  }

  // Ensure all required fields exist
  const detectedCardType = parsedResponse.card_type || 'business_card';

  const defaultParsed: ContactData = {
    full_name: '',
    title: '',
    company: '',
    email: '',
    phone: '',
    address_line: '',
    city: '',
    state_region: '',
    postal_code: '',
    country: '',
    notes: '',
    source_user: sourceUser,
    card_type: detectedCardType,
    // Organization fields
    event_name: eventName,
    school_name: schoolName,
    event_date: eventDate,
    batch_id: batchId,
    // Prospect card fields
    gender: '',
    first_name: '',
    middle_name: '',
    last_name: '',
    preferred_first_name: '',
    date_of_birth: '',
    email_confirmation: '',
    country_of_citizenship: '',
    current_school: '',
    year_entering_university: '',
    entry_status: '',
  };

  const finalParsed = { ...defaultParsed, ...parsedResponse.parsed, source_user: sourceUser };

  const result = {
    raw_text: parsedResponse.raw_text || '',
    parsed: finalParsed,
    detected_language: parsedResponse.detected_language || 'English',
    translations_made: parsedResponse.translations_made || false,
    card_type: detectedCardType,
  };

  console.log('Successfully processed OCR:', {
    raw_text_length: result.raw_text.length,
    parsed_fields: Object.keys(result.parsed).filter(
      (key) => (result.parsed as any)[key]
    ),
    detected_language: result.detected_language,
    translations_made: result.translations_made,
  });

  return result;
}
