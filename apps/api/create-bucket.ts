import { createClient } from '@supabase/supabase-js';
import { config } from './src/config/env';

const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);

async function create() {
  console.log(`Ensuring bucket ${config.AUDIO_STORAGE_BUCKET} exists...`);
  const { data, error } = await supabase.storage.createBucket(config.AUDIO_STORAGE_BUCKET, {
    public: false,
  });

  if (error) {
    if (error.message.includes('already exists')) {
      console.log('Bucket already exists.');
    } else {
      console.error('Failed to create bucket:', error);
    }
  } else {
    console.log('Bucket created successfully:', data);
  }
}

create();
