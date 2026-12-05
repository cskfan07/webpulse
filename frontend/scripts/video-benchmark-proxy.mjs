import { createLab } from './network-lab.mjs';
import { fileURLToPath } from 'node:url';
createLab({dist:fileURLToPath(new URL('../dist-video-benchmark',import.meta.url))}).listen(4174,'127.0.0.1',()=>console.log('Local video benchmark proxy: 127.0.0.1:4174'));
