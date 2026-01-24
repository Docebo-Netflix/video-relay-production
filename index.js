/**
 * Universal xAPI Relay Server
 * ============================
 * Transforms simple JSON events into valid xAPI statements for Watershed LRS
 * 
 * Supported Event Types:
 * 1. course_launched - Traffic source, course start
 * 2. course_exited - Total course duration
 * 3. section_exited - Time per section
 * 4. interaction_clicked - Flashcards, tabs, buttons, hotspots
 * 5. video_* - Play, pause, progress, complete
 * 6. link_clicked - External/internal link clicks
 * 
 * Deploy to Render.com as a Web Service
 */

const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
app.use(cors());
app.use(express.json());

// ============================================
// CONFIGURATION
// ============================================
const CONFIG = {
  // Watershed LRS credentials (set in Render Environment Variables)
  WATERSHED_ENDPOINT: process.env.WATERSHED_ENDPOINT || 'https://watershed.example.com/api/organizations/YOUR_ORG/lrs/statements',
  WATERSHED_KEY: process.env.WATERSHED_KEY || '',
  WATERSHED_SECRET: process.env.WATERSHED_SECRET || '',
  
  // Default homepage for actor accounts
  DEFAULT_HOMEPAGE: process.env.DEFAULT_HOMEPAGE || 'https://netflix.docebosaas.com',
  
  // Server port
  PORT: process.env.PORT || 3000
};

// ============================================
// xAPI VERB DEFINITIONS
// ============================================
const VERBS = {
  // Course verbs
  launched: {
    id: 'http://adlnet.gov/expapi/verbs/launched',
    display: { 'en-US': 'launched' }
  },
  exited: {
    id: 'http://adlnet.gov/expapi/verbs/exited',
    display: { 'en-US': 'exited' }
  },
  completed: {
    id: 'http://adlnet.gov/expapi/verbs/completed',
    display: { 'en-US': 'completed' }
  },
  
  // Interaction verbs
  interacted: {
    id: 'http://adlnet.gov/expapi/verbs/interacted',
    display: { 'en-US': 'interacted' }
  },
  experienced: {
    id: 'http://adlnet.gov/expapi/verbs/experienced',
    display: { 'en-US': 'experienced' }
  },
  
  // Video verbs
  initialized: {
    id: 'http://adlnet.gov/expapi/verbs/initialized',
    display: { 'en-US': 'initialized' }
  },
  played: {
    id: 'https://w3id.org/xapi/video/verbs/played',
    display: { 'en-US': 'played' }
  },
  paused: {
    id: 'https://w3id.org/xapi/video/verbs/paused',
    display: { 'en-US': 'paused' }
  },
  seeked: {
    id: 'https://w3id.org/xapi/video/verbs/seeked',
    display: { 'en-US': 'seeked' }
  },
  
  // Link verb
  clicked: {
    id: 'http://adlnet.gov/expapi/verbs/interacted',
    display: { 'en-US': 'clicked' }
  }
};

// ============================================
// xAPI ACTIVITY TYPES
// ============================================
const ACTIVITY_TYPES = {
  course: 'http://adlnet.gov/expapi/activities/course',
  module: 'http://adlnet.gov/expapi/activities/module',
  lesson: 'http://adlnet.gov/expapi/activities/lesson',
  interaction: 'http://adlnet.gov/expapi/activities/cmi.interaction',
  video: 'https://w3id.org/xapi/video/activity-type/video',
  link: 'http://adlnet.gov/expapi/activities/link',
  media: 'http://adlnet.gov/expapi/activities/media'
};

// ============================================
// HELPER: Build Actor
// ============================================
function buildActor(event) {
  const actor = {
    objectType: 'Agent',
    name: event.learner_name || 'Unknown Learner'
  };

  // Prefer email (mbox) for identification
  if (event.learner_email) {
    actor.mbox = `mailto:${event.learner_email}`;
  } else {
    // Fall back to account
    actor.account = {
      homePage: event.lrs_homepage || CONFIG.DEFAULT_HOMEPAGE,
      name: event.learner_id || 'unknown'
    };
  }

  return actor;
}

// ============================================
// HELPER: Build Base Statement
// ============================================
function buildBaseStatement(event, verb, object) {
  return {
    actor: buildActor(event),
    verb: verb,
    object: object,
    timestamp: event.timestamp || new Date().toISOString()
  };
}

// ============================================
// HELPER: Generate Activity ID
// ============================================
function generateActivityId(event, type, identifier) {
  const homepage = event.lrs_homepage || CONFIG.DEFAULT_HOMEPAGE;
  const courseId = event.course_id || 'unknown-course';
  return `${homepage}/learn/course/${courseId}/${type}/${identifier || 'main'}`;
}

// ============================================
// TRANSFORM: Course Launched
// ============================================
function transformCourseLaunched(event) {
  const statement = buildBaseStatement(
    event,
    VERBS.launched,
    {
      objectType: 'Activity',
      id: generateActivityId(event, 'course'),
      definition: {
        type: ACTIVITY_TYPES.course,
        name: { 'en-US': event.course_name || 'Unknown Course' },
        description: { 'en-US': `Course: ${event.course_name || 'Unknown Course'}` }
      }
    }
  );

  // Add traffic source as context extensions
  statement.context = {
    extensions: {
      'https://xapi.netflix.com/extensions/traffic-source': event.traffic_source || 'direct',
      'https://xapi.netflix.com/extensions/traffic-medium': event.traffic_medium || null,
      'https://xapi.netflix.com/extensions/traffic-campaign': event.traffic_campaign || null,
      'https://xapi.netflix.com/extensions/session-id': event.session_id || null,
      'https://xapi.netflix.com/extensions/page-url': event.page_url || null,
      'https://xapi.netflix.com/extensions/referrer': event.referrer || null
    }
  };

  // Remove null values from extensions
  Object.keys(statement.context.extensions).forEach(key => {
    if (statement.context.extensions[key] === null) {
      delete statement.context.extensions[key];
    }
  });

  return statement;
}

// ============================================
// TRANSFORM: Course Exited
// ============================================
function transformCourseExited(event) {
  const statement = buildBaseStatement(
    event,
    VERBS.exited,
    {
      objectType: 'Activity',
      id: generateActivityId(event, 'course'),
      definition: {
        type: ACTIVITY_TYPES.course,
        name: { 'en-US': event.course_name || 'Unknown Course' }
      }
    }
  );

  // Add duration as result
  statement.result = {
    duration: formatISO8601Duration(event.total_duration_seconds || 0),
    extensions: {
      'https://xapi.netflix.com/extensions/duration-seconds': event.total_duration_seconds || 0,
      'https://xapi.netflix.com/extensions/duration-formatted': event.total_duration_formatted || '0:00'
    }
  };

  // Add summary of interactions
  if (event.flashcards_clicked || event.images_clicked || event.videos_watched || event.links_clicked) {
    statement.result.extensions['https://xapi.netflix.com/extensions/interactions-summary'] = {
      flashcards_clicked: event.flashcards_clicked || [],
      images_clicked: event.images_clicked || [],
      videos_watched: event.videos_watched || [],
      links_clicked: event.links_clicked || []
    };
  }

  statement.context = {
    extensions: {
      'https://xapi.netflix.com/extensions/session-id': event.session_id || null
    }
  };

  // Remove null values from context.extensions
  Object.keys(statement.context.extensions).forEach(key => {
    if (statement.context.extensions[key] === null) {
      delete statement.context.extensions[key];
    }
  });

  return statement;
}

// ============================================
// TRANSFORM: Section Exited
// ============================================
function transformSectionExited(event) {
  const statement = buildBaseStatement(
    event,
    VERBS.experienced,
    {
      objectType: 'Activity',
      id: generateActivityId(event, 'section', event.section_id || event.block_id),
      definition: {
        type: ACTIVITY_TYPES.lesson,
        name: { 'en-US': event.section_name || 'Unknown Section' }
      }
    }
  );

  statement.result = {
    duration: formatISO8601Duration(event.section_duration_seconds || 0),
    extensions: {
      'https://xapi.netflix.com/extensions/duration-seconds': event.section_duration_seconds || 0,
      'https://xapi.netflix.com/extensions/duration-formatted': event.section_duration_formatted || '0:00'
    }
  };

  // Add course as parent
  statement.context = {
    contextActivities: {
      parent: [{
        objectType: 'Activity',
        id: generateActivityId(event, 'course'),
        definition: {
          type: ACTIVITY_TYPES.course,
          name: { 'en-US': event.course_name || 'Unknown Course' }
        }
      }]
    },
    extensions: {
      'https://xapi.netflix.com/extensions/session-id': event.session_id || null,
      'https://xapi.netflix.com/extensions/block-id': event.block_id || null
    }
  };

  // Remove null values from context.extensions
  Object.keys(statement.context.extensions).forEach(key => {
    if (statement.context.extensions[key] === null) {
      delete statement.context.extensions[key];
    }
  });

  return statement;
}

// ============================================
// TRANSFORM: Interaction Clicked
// ============================================
function transformInteractionClicked(event) {
  // Use content_id if available (stable identifier), otherwise fall back to block_id
  const interactionId = event.content_id || event.block_id || event.interaction_id || 'unknown';
  
  const statement = buildBaseStatement(
    event,
    VERBS.interacted,
    {
      objectType: 'Activity',
      id: generateActivityId(event, 'interaction', interactionId),
      definition: {
        type: ACTIVITY_TYPES.interaction,
        name: { 'en-US': event.interaction_name || event.element_name || 'Unknown Interaction' },
        description: { 'en-US': `${event.interaction_type || 'interaction'}: ${event.element_name || event.interaction_name || 'element'}` }
      }
    }
  );

  // Add interaction details as result
  statement.result = {
    extensions: {
      'https://xapi.netflix.com/extensions/interaction-type': event.interaction_type || null,
      'https://xapi.netflix.com/extensions/element-type': event.element_type || null,
      'https://xapi.netflix.com/extensions/element-index': event.element_index || null,
      'https://xapi.netflix.com/extensions/element-name': event.element_name || null,
      // Stable identifiers for dashboard aggregation
      'https://xapi.netflix.com/extensions/content-id': event.content_id || null,
      'https://xapi.netflix.com/extensions/element-id': event.element_id || null
    }
  };
  
  // Only add response if we have a value (xAPI requires string, not null)
  if (event.element_name || event.element_text) {
    statement.result.response = event.element_name || event.element_text;
  }

  // Add completion tracking for multi-element interactions (flashcards, tabs, etc.)
  const total = event.total_elements || event.total_cards || event.total_tabs || event.total_items;
  const clicked = event.elements_clicked_count || event.cards_clicked_count || event.tabs_clicked_count || event.items_clicked_count || 0;
  const allViewed = event.all_elements_viewed || event.all_cards_viewed || event.all_tabs_viewed || event.all_items_viewed || false;
  
  if (total) {
    statement.result.extensions['https://xapi.netflix.com/extensions/total-elements'] = total;
    statement.result.extensions['https://xapi.netflix.com/extensions/elements-clicked-count'] = clicked;
    statement.result.extensions['https://xapi.netflix.com/extensions/all-elements-viewed'] = allViewed;
    
    // Mark as complete if all elements viewed
    if (allViewed) {
      statement.result.completion = true;
    }
  }

  // Add course as parent
  statement.context = {
    contextActivities: {
      parent: [{
        objectType: 'Activity',
        id: generateActivityId(event, 'course'),
        definition: {
          type: ACTIVITY_TYPES.course,
          name: { 'en-US': event.course_name || 'Unknown Course' }
        }
      }]
    },
    extensions: {
      'https://xapi.netflix.com/extensions/session-id': event.session_id || null,
      'https://xapi.netflix.com/extensions/block-id': event.block_id || null,
      'https://xapi.netflix.com/extensions/content-id': event.content_id || null
    }
  };

  // Remove null values from result.extensions
  Object.keys(statement.result.extensions).forEach(key => {
    if (statement.result.extensions[key] === null) {
      delete statement.result.extensions[key];
    }
  });

  // Remove null values from context.extensions
  Object.keys(statement.context.extensions).forEach(key => {
    if (statement.context.extensions[key] === null) {
      delete statement.context.extensions[key];
    }
  });

  return statement;
}

// ============================================
// TRANSFORM: Video Events
// ============================================
function transformVideoEvent(event) {
  // Map event types to verbs
  const videoVerbs = {
    'video_initialized': VERBS.initialized,
    'video_played': VERBS.played,
    'video_paused': VERBS.paused,
    'video_seeked': VERBS.seeked,
    'video_progress': VERBS.played,
    'video_completed': VERBS.completed,
    // Legacy event names
    'initialized': VERBS.initialized,
    'played': VERBS.played,
    'paused': VERBS.paused,
    'resumed': VERBS.played,
    'seeked': VERBS.seeked,
    'progress': VERBS.played,
    'completed': VERBS.completed,
    'checkpoint': VERBS.played
  };

  const verb = videoVerbs[event.event] || VERBS.played;
  // Use content_id if available (stable identifier), otherwise fall back to video_id/block_id
  const videoId = event.content_id || event.video_id || event.block_id || 'unknown';

  const statement = buildBaseStatement(
    event,
    verb,
    {
      objectType: 'Activity',
      id: generateActivityId(event, 'video', videoId),
      definition: {
        type: ACTIVITY_TYPES.video,
        name: { 'en-US': event.video_name || 'Unknown Video' }
      }
    }
  );

  // Add video progress as result
  statement.result = {
    extensions: {
      'https://w3id.org/xapi/video/extensions/time': event.video_time_seconds || event.currentTime || 0,
      'https://w3id.org/xapi/video/extensions/progress': (event.progress_percent || 0) / 100,
      'https://w3id.org/xapi/video/extensions/length': event.video_duration_seconds || event.duration || 0
    }
  };

  // Mark completion
  if (event.event === 'video_completed' || event.event === 'completed') {
    statement.result.completion = true;
  }

  // Add context with video profile
  statement.context = {
    contextActivities: {
      parent: [{
        objectType: 'Activity',
        id: generateActivityId(event, 'course'),
        definition: {
          type: ACTIVITY_TYPES.course,
          name: { 'en-US': event.course_name || 'Unknown Course' }
        }
      }],
      category: [{
        objectType: 'Activity',
        id: 'https://w3id.org/xapi/video',
        definition: {
          type: 'http://adlnet.gov/expapi/activities/profile',
          name: { 'en-US': 'Video Profile' }
        }
      }]
    },
    extensions: {
      'https://w3id.org/xapi/video/extensions/session-id': event.session_id || null,
      'https://xapi.netflix.com/extensions/content-id': event.content_id || null,
      'https://xapi.netflix.com/extensions/video-id': event.video_id || null
    }
  };

  // Remove null values from context.extensions
  Object.keys(statement.context.extensions).forEach(key => {
    if (statement.context.extensions[key] === null) {
      delete statement.context.extensions[key];
    }
  });

  return statement;
}

// ============================================
// TRANSFORM: Link Clicked
// ============================================
function transformLinkClicked(event) {
  const statement = buildBaseStatement(
    event,
    VERBS.clicked,
    {
      objectType: 'Activity',
      id: event.link_url || generateActivityId(event, 'link', event.link_id || 'unknown'),
      definition: {
        type: ACTIVITY_TYPES.link,
        name: { 'en-US': event.link_text || event.link_url || 'Unknown Link' }
      }
    }
  );

  statement.result = {
    extensions: {
      'https://xapi.netflix.com/extensions/link-url': event.link_url || null,
      'https://xapi.netflix.com/extensions/link-text': event.link_text || null,
      'https://xapi.netflix.com/extensions/link-type': event.link_type || 'external'
    }
  };

  // Add course as parent
  statement.context = {
    contextActivities: {
      parent: [{
        objectType: 'Activity',
        id: generateActivityId(event, 'course'),
        definition: {
          type: ACTIVITY_TYPES.course,
          name: { 'en-US': event.course_name || 'Unknown Course' }
        }
      }]
    },
    extensions: {
      'https://xapi.netflix.com/extensions/session-id': event.session_id || null,
      'https://xapi.netflix.com/extensions/block-id': event.block_id || null
    }
  };

  // Remove null values from extensions
  Object.keys(statement.result.extensions).forEach(key => {
    if (statement.result.extensions[key] === null) {
      delete statement.result.extensions[key];
    }
  });
  Object.keys(statement.context.extensions).forEach(key => {
    if (statement.context.extensions[key] === null) {
      delete statement.context.extensions[key];
    }
  });

  return statement;
}

// ============================================
// HELPER: Format ISO 8601 Duration
// ============================================
function formatISO8601Duration(seconds) {
  if (!seconds || seconds < 0) return 'PT0S';
  
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  
  let duration = 'PT';
  if (hours > 0) duration += `${hours}H`;
  if (minutes > 0) duration += `${minutes}M`;
  if (secs > 0 || duration === 'PT') duration += `${secs}S`;
  
  return duration;
}

// ============================================
// MAIN: Transform Event to xAPI Statement
// ============================================
function transformToXAPI(event) {
  const eventType = event.event || event.event_type || 'unknown';
  
  // Route to appropriate transformer
  switch (eventType) {
    // Course events
    case 'launched':
    case 'course_launched':
      return transformCourseLaunched(event);
      
    case 'exited':
    case 'course_exited':
      return transformCourseExited(event);
    
    // Section events
    case 'section_entered':
      // We don't typically send section_entered to LRS, but could if needed
      return null;
      
    case 'section_exited':
      return transformSectionExited(event);
    
    // Interaction events
    case 'interaction_clicked':
    case 'clicked':
    case 'interacted':
      return transformInteractionClicked(event);
    
    // Video events
    case 'video_initialized':
    case 'video_played':
    case 'video_paused':
    case 'video_seeked':
    case 'video_progress':
    case 'video_completed':
    case 'initialized':
    case 'played':
    case 'paused':
    case 'resumed':
    case 'seeked':
    case 'progress':
    case 'completed':
    case 'checkpoint':
      return transformVideoEvent(event);
    
    // Link events
    case 'link_clicked':
      return transformLinkClicked(event);
    
    default:
      console.log(`[Warning] Unknown event type: ${eventType}`);
      return null;
  }
}

// ============================================
// SEND TO WATERSHED
// ============================================
async function sendToWatershed(statement) {
  if (!statement) return { success: false, error: 'No statement to send' };
  
  const auth = Buffer.from(`${CONFIG.WATERSHED_KEY}:${CONFIG.WATERSHED_SECRET}`).toString('base64');
  
  console.log('[Watershed] Sending statement:', JSON.stringify(statement, null, 2));
  
  try {
    const response = await fetch(CONFIG.WATERSHED_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${auth}`,
        'X-Experience-API-Version': '1.0.3'
      },
      body: JSON.stringify(statement)
    });
    
    const responseText = await response.text();
    
    if (response.ok) {
      console.log(`[Watershed] Success: ${response.status}`, responseText);
      return { success: true, status: response.status, response: responseText };
    } else {
      console.error(`[Watershed] Error response: ${response.status}`, responseText);
      return { success: false, status: response.status, error: responseText };
    }
  } catch (error) {
    console.error('[Watershed] Network error:', error.message);
    return { success: false, error: error.message };
  }
}

// ============================================
// API ENDPOINTS
// ============================================

// Health check
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Universal xAPI Relay Server',
    version: '2.0.0',
    endpoints: {
      events: 'POST /events',
      legacy: 'POST /video-events'
    },
    supported_events: [
      'course_launched', 'course_exited',
      'section_exited',
      'interaction_clicked',
      'video_played', 'video_paused', 'video_progress', 'video_completed',
      'link_clicked'
    ]
  });
});

// Main events endpoint
app.post('/events', async (req, res) => {
  const event = req.body;
  
  console.log(`\n[Event] Received: ${event.event || 'unknown'}`);
  console.log('[Event] Data:', JSON.stringify(event, null, 2));
  
  // Transform to xAPI
  const statement = transformToXAPI(event);
  
  if (!statement) {
    console.log('[Event] Skipped - no statement generated');
    return res.json({ success: true, skipped: true, reason: 'Event type not mapped to xAPI statement' });
  }
  
  // Send to Watershed
  const result = await sendToWatershed(statement);
  
  if (result.success) {
    res.json({ success: true, statement_id: result.response });
  } else {
    res.status(500).json({ success: false, error: result.error });
  }
});

// Legacy video-events endpoint (backwards compatibility)
app.post('/video-events', async (req, res) => {
  const event = req.body;
  
  console.log(`\n[Legacy] Received: ${event.event || 'unknown'}`);
  
  // Transform to xAPI
  const statement = transformToXAPI(event);
  
  if (!statement) {
    return res.json({ success: true, skipped: true });
  }
  
  // Send to Watershed
  const result = await sendToWatershed(statement);
  
  if (result.success) {
    res.json({ success: true, statement_id: result.response });
  } else {
    res.status(500).json({ success: false, error: result.error });
  }
});

// Batch events endpoint
app.post('/events/batch', async (req, res) => {
  const events = req.body.events || [];
  
  console.log(`\n[Batch] Received ${events.length} events`);
  
  const results = [];
  for (const event of events) {
    const statement = transformToXAPI(event);
    if (statement) {
      const result = await sendToWatershed(statement);
      results.push({ event: event.event, ...result });
    }
  }
  
  res.json({ success: true, results });
});

// ============================================
// START SERVER
// ============================================
app.listen(CONFIG.PORT, () => {
  console.log('========================================');
  console.log('Universal xAPI Relay Server v2.0.0');
  console.log(`Running on port ${CONFIG.PORT}`);
  console.log(`Watershed endpoint: ${CONFIG.WATERSHED_ENDPOINT}`);
  console.log('========================================');
});
