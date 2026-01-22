/**
 * xAPI Video & Section Tracking Relay Server
 * 
 * This server receives tracking events from Storyline/Rise courses
 * and forwards them as xAPI statements to Watershed LRS.
 * 
 * Supports:
 * - Video events (play, pause, seek, complete)
 * - Section events (enter, exit, duration)
 * - Traffic source tracking
 * - Interaction tracking
 */

const express = require('express');
const cors = require('cors');

const app = express();

// ==================== CONFIGURATION ====================

const CONFIG = {
  PORT: process.env.PORT || 3000,
  
  WATERSHED: {
    ENDPOINT: process.env.WATERSHED_ENDPOINT || 'https://watershedlrs.com/api/organizations/26435/lrs/',
    KEY: process.env.WATERSHED_KEY || 'your-key-here',
    SECRET: process.env.WATERSHED_SECRET || 'your-secret-here'
  },
  
  ALLOWED_ORIGINS: [
    'https://netflix.docebosaas.com',
    'https://netflixtest.docebosaas.com',
    'https://netflixsandbox.docebosaas.com',
    'http://localhost',
    'http://127.0.0.1'
  ],
  
  ALLOWED_PATTERNS: [
    /\.cloudfront\.net$/,
    /\.docebosaas\.com$/,
    /\.articulate\.com$/
  ],
  
  DEBUG: process.env.DEBUG === 'true' || true
};

// ==================== MIDDLEWARE ====================

app.use(cors({
  origin: function(origin, callback) {
    if (!origin) return callback(null, true);
    
    const isExactMatch = CONFIG.ALLOWED_ORIGINS.some(allowed => 
      origin.startsWith(allowed)
    );
    
    const isPatternMatch = CONFIG.ALLOWED_PATTERNS.some(pattern =>
      pattern.test(origin)
    );
    
    const isAllowed = isExactMatch || isPatternMatch || 
      origin.includes('docebo') || origin.includes('cloudfront') || origin.includes('articulate');
    
    callback(null, true);
  },
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  if (CONFIG.DEBUG) {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  }
  next();
});

// ==================== xAPI VERB MAPPING ====================

const XAPI_VERBS = {
  // Video events
  initialized: {
    id: 'http://adlnet.gov/expapi/verbs/initialized',
    display: { 'en-US': 'initialized' }
  },
  played: {
    id: 'https://w3id.org/xapi/video/verbs/played',
    display: { 'en-US': 'played' }
  },
  resumed: {
    id: 'http://adlnet.gov/expapi/verbs/resumed',
    display: { 'en-US': 'resumed' }
  },
  paused: {
    id: 'https://w3id.org/xapi/video/verbs/paused',
    display: { 'en-US': 'paused' }
  },
  seeked: {
    id: 'https://w3id.org/xapi/video/verbs/seeked',
    display: { 'en-US': 'seeked' }
  },
  completed: {
    id: 'http://adlnet.gov/expapi/verbs/completed',
    display: { 'en-US': 'completed' }
  },
  terminated: {
    id: 'http://adlnet.gov/expapi/verbs/terminated',
    display: { 'en-US': 'terminated' }
  },
  checkpoint: {
    id: 'http://adlnet.gov/expapi/verbs/progressed',
    display: { 'en-US': 'progressed' }
  },
  // Section/Navigation events
  launched: {
    id: 'http://adlnet.gov/expapi/verbs/launched',
    display: { 'en-US': 'launched' }
  },
  entered: {
    id: 'http://adlnet.gov/expapi/verbs/initialized',
    display: { 'en-US': 'entered' }
  },
  exited: {
    id: 'http://adlnet.gov/expapi/verbs/exited',
    display: { 'en-US': 'exited' }
  },
  // Interaction events
  interacted: {
    id: 'http://adlnet.gov/expapi/verbs/interacted',
    display: { 'en-US': 'interacted' }
  },
  clicked: {
    id: 'http://adlnet.gov/expapi/verbs/interacted',
    display: { 'en-US': 'clicked' }
  }
};

// ==================== xAPI STATEMENT BUILDER ====================

function buildXapiStatement(eventData) {
  const {
    event,
    course_name,
    course_id,
    video_id,
    video_name,
    video_time_seconds,
    video_duration_seconds,
    progress_percent,
    learner,
    occurred_at,
    page_url,
    source,
    section_id,
    section_name,
    section_duration_seconds,
    traffic_source,
    traffic_campaign,
    traffic_medium,
    interaction_id,
    interaction_name,
    interaction_type,
    link_url
  } = eventData;

  const verb = XAPI_VERBS[event] || XAPI_VERBS.interacted;

  // Build actor
  const actor = {
    objectType: 'Agent',
    name: learner?.learner_name || 'Unknown Learner'
  };

  if (learner?.email) {
    actor.mbox = `mailto:${learner.email}`;
  } else if (learner?.learner_id) {
    actor.account = {
      homePage: 'https://netflix.docebosaas.com',
      name: learner.learner_id
    };
  }

  // Build object based on event type
  let object;
  
  if (['entered', 'exited', 'launched'].includes(event)) {
    object = {
      objectType: 'Activity',
      id: `https://netflix.docebosaas.com/learn/course/${course_id}/section/${section_id || 'unknown'}`,
      definition: {
        type: 'http://adlnet.gov/expapi/activities/module',
        name: { 'en-US': section_name || 'Unknown Section' },
        description: { 'en-US': `Section from ${course_name}` }
      }
    };
  }
  else if (['interacted', 'clicked'].includes(event)) {
    object = {
      objectType: 'Activity',
      id: `https://netflix.docebosaas.com/learn/course/${course_id}/interaction/${interaction_id || 'unknown'}`,
      definition: {
        type: 'http://adlnet.gov/expapi/activities/interaction',
        name: { 'en-US': interaction_name || 'Unknown Interaction' },
        description: { 'en-US': `${interaction_type || 'Interaction'} from ${course_name}` }
      }
    };
  }
  else {
    object = {
      objectType: 'Activity',
      id: `https://netflix.docebosaas.com/learn/course/${course_id}/video/${video_id || 'unknown'}`,
      definition: {
        type: 'https://w3id.org/xapi/video/activity-type/video',
        name: { 'en-US': video_name || 'Unknown Video' },
        description: { 'en-US': `Video from ${course_name}` }
      }
    };
  }

  // Build result
  let result = {};
  
  if (video_time_seconds !== undefined || video_duration_seconds !== undefined) {
    result.extensions = {
      'https://w3id.org/xapi/video/extensions/time': video_time_seconds || 0,
      'https://w3id.org/xapi/video/extensions/progress': (progress_percent || 0) / 100,
      'https://w3id.org/xapi/video/extensions/length': video_duration_seconds || 0
    };
  }
  
  if (event === 'exited' && section_duration_seconds !== undefined) {
    result.duration = `PT${section_duration_seconds}S`;
    result.extensions = {
      ...result.extensions,
      'https://netflix.com/xapi/extensions/section-duration-seconds': section_duration_seconds
    };
  }

  if (link_url) {
    result.extensions = {
      ...result.extensions,
      'https://netflix.com/xapi/extensions/link-url': link_url
    };
  }

  if (event === 'completed') {
    result.completion = true;
    result.success = true;
  }

  // Build context
  const context = {
    contextActivities: {
      parent: [{
        objectType: 'Activity',
        id: `https://netflix.docebosaas.com/learn/course/${course_id}`,
        definition: {
          type: 'http://adlnet.gov/expapi/activities/course',
          name: { 'en-US': course_name || 'Unknown Course' }
        }
      }],
      category: [{
        objectType: 'Activity',
        id: section_id ? 'https://netflix.com/xapi/profile/section-tracking' : 'https://w3id.org/xapi/video',
        definition: {
          type: 'http://adlnet.gov/expapi/activities/profile',
          name: { 'en-US': section_id ? 'Section Tracking Profile' : 'Video Profile' }
        }
      }]
    },
    extensions: {
      'https://w3id.org/xapi/video/extensions/session-id': learner?.session_id || 'unknown',
      'http://id.tincanapi.com/extension/browser-info': {
        page_url: page_url,
        source: source
      }
    }
  };

  if (traffic_source || traffic_campaign || traffic_medium) {
    context.extensions['https://netflix.com/xapi/extensions/traffic-source'] = {
      source: traffic_source || 'direct',
      campaign: traffic_campaign || '',
      medium: traffic_medium || ''
    };
  }

  return {
    actor,
    verb,
    object,
    result,
    context,
    timestamp: occurred_at || new Date().toISOString()
  };
}

// ==================== WATERSHED API ====================

async function sendToWatershed(statement) {
  const endpoint = CONFIG.WATERSHED.ENDPOINT.replace(/\/$/, '') + '/statements';
  const auth = Buffer.from(`${CONFIG.WATERSHED.KEY}:${CONFIG.WATERSHED.SECRET}`).toString('base64');

  if (CONFIG.DEBUG) {
    console.log('[Watershed] Sending statement:', JSON.stringify(statement, null, 2));
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${auth}`,
        'X-Experience-API-Version': '1.0.3'
      },
      body: JSON.stringify(statement)
    });

    const responseText = await response.text();
    
    if (!response.ok) {
      console.error('[Watershed] Error response:', response.status, responseText);
      return { success: false, status: response.status, error: responseText };
    }

    if (CONFIG.DEBUG) {
      console.log('[Watershed] Success:', response.status, responseText);
    }

    return { success: true, status: response.status, data: responseText };

  } catch (error) {
    console.error('[Watershed] Network error:', error.message);
    return { success: false, error: error.message };
  }
}

// ==================== API ROUTES ====================

app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'xAPI Tracking Relay - Production',
    version: '2.0.0',
    timestamp: new Date().toISOString()
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'healthy' });
});

app.post('/video-events', async (req, res) => {
  try {
    const eventData = req.body;

    if (!eventData || !eventData.event) {
      return res.status(400).json({ error: 'Missing required field: event' });
    }

    if (CONFIG.DEBUG) {
      console.log('[Event] Received:', eventData.event, eventData.video_name || eventData.section_name || '');
    }

    const statement = buildXapiStatement(eventData);
    const result = await sendToWatershed(statement);

    if (result.success) {
      res.json({ success: true, message: 'Event recorded', statement_id: result.data });
    } else {
      res.json({ success: false, message: 'Event received but LRS returned error', error: result.error });
    }

  } catch (error) {
    console.error('[Error] Processing event:', error);
    res.status(500).json({ error: 'Internal server error', message: error.message });
  }
});

app.get('/debug/test-connection', async (req, res) => {
  const testStatement = buildXapiStatement({
    event: 'initialized',
    course_name: 'Connection Test',
    course_id: 'test',
    video_id: 'test-video',
    video_name: 'Test Video',
    video_time_seconds: 0,
    video_duration_seconds: 60,
    progress_percent: 0,
    learner: {
      learner_id: 'test-user',
      learner_name: 'Test User',
      email: 'test@example.com',
      session_id: 'test-session'
    },
    occurred_at: new Date().toISOString(),
    page_url: 'https://test.example.com',
    source: 'connection-test'
  });

  const result = await sendToWatershed(testStatement);
  res.json({ 
    test: 'Watershed Connection', 
    result, 
    statement_sent: testStatement,
    endpoint: CONFIG.WATERSHED.ENDPOINT
  });
});

app.get('/debug/config', (req, res) => {
  res.json({
    endpoint: CONFIG.WATERSHED.ENDPOINT,
    keyConfigured: !!CONFIG.WATERSHED.KEY,
    secretConfigured: !!CONFIG.WATERSHED.SECRET,
    debug: CONFIG.DEBUG
  });
});

// ==================== SERVER START ====================

app.listen(CONFIG.PORT, () => {
  console.log(`===============================================`);
  console.log(`  xAPI Tracking Relay Server - PRODUCTION`);
  console.log(`===============================================`);
  console.log(`  Port: ${CONFIG.PORT}`);
  console.log(`  Watershed: ${CONFIG.WATERSHED.ENDPOINT}`);
  console.log(`  Debug: ${CONFIG.DEBUG}`);
  console.log(`===============================================`);
});
