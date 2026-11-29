import { capabilities } from './capabilities.js';
import { connect } from './connect.js';
import { generateImage } from './generate-image.js';
import { generateVideo } from './generate-video.js';
import { inspect } from './inspect.js';
import { mediaDownload } from './media-download.js';
import { projectOpen } from './project-open.js';
import { sceneAdd } from './scene-add.js';
import { sceneExtend } from './scene-extend.js';
import { sceneList } from './scene-list.js';
import { sceneStatus } from './scene-status.js';
import { screenshot } from './screenshot.js';
import { status } from './status.js';
export const tools = [
    connect,
    status,
    screenshot,
    inspect,
    projectOpen,
    capabilities,
    generateVideo,
    generateImage,
    mediaDownload,
    sceneList,
    sceneAdd,
    sceneStatus,
    sceneExtend,
];
//# sourceMappingURL=index.js.map