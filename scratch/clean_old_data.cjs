const fs = require('fs');
const path = require('path');

const PUBLIC_DATA_DIR = path.join(__dirname, '../public/data');

if (fs.existsSync(PUBLIC_DATA_DIR)) {
  const files = fs.readdirSync(PUBLIC_DATA_DIR);
  let count = 0;
  for (const file of files) {
    if (file.endsWith('.json')) {
      // If it is an old file (does not contain _chunk_ and does not end with _meta.json)
      if (!file.includes('_chunk_') && !file.endsWith('_meta.json')) {
        fs.unlinkSync(path.join(PUBLIC_DATA_DIR, file));
        count++;
      }
    }
  }
  console.log(`🧹 Cleaned up ${count} old unpartitioned JSON files from public/data/ successfully!`);
}
