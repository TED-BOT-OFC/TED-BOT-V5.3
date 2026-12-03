const axios = require('axios');
const { API_KEY_TED2 } = require('../settings/config.json');

const WELCOME_PREVIEW_URL = 'https://api.tedhost.com.br/api/welcome/v1/preview';
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

async function downloadAvatar(avatarUrl) {
  if (typeof avatarUrl !== 'string' || !/^https:\/\//i.test(avatarUrl)) return null;
  const response = await axios.get(avatarUrl, {
    responseType: 'arraybuffer',
    timeout: 7000,
    maxContentLength: MAX_AVATAR_BYTES,
    maxBodyLength: MAX_AVATAR_BYTES,
    maxRedirects: 0,
    headers: { Accept: 'image/*', 'User-Agent': 'TED-BOT/5.3' }
  });
  const buffer = Buffer.from(response.data);
  if (!buffer.length || buffer.length > MAX_AVATAR_BYTES) throw new Error('Avatar vazio ou acima de 5 MB.');
  const contentType = String(response.headers?.['content-type'] || 'image/jpeg').split(';')[0].toLowerCase();
  const mime = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(contentType) ? contentType : 'image/jpeg';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

async function createWelcomePreview({ avatarUrl, displayName, groupName, memberCount, showGroupInfo = true, style = 'premium' }) {
  let avatarBase64 = null;
  try {
    avatarBase64 = await downloadAvatar(avatarUrl);
  } catch (error) {
    console.warn('[welcome.api] não foi possível baixar o avatar:', error?.message || error);
  }

  if (!API_KEY_TED2) throw new Error('API_KEY_TED2 não está configurada em settings/config.json.');

  const response = await axios.post(WELCOME_PREVIEW_URL, {
    displayName: String(displayName || 'Membro').slice(0, 100),
    groupName: String(groupName || 'grupo').slice(0, 100),
    memberCount: Number(memberCount) || 0,
    showGroupInfo: Boolean(showGroupInfo),
    style: style === 'minimal' ? 'minimal' : 'premium',
    ...(avatarBase64 ? { avatarBase64 } : {})
  }, {
    responseType: 'arraybuffer',
    timeout: 30000,
    maxContentLength: 8 * 1024 * 1024,
    headers: { Accept: 'image/png', 'Content-Type': 'application/json', 'User-Agent': 'TED-BOT/5.3', ...(API_KEY_TED2 ? { 'x-api-key': API_KEY_TED2 } : {}) }
  });

  const contentType = String(response.headers?.['content-type'] || '').toLowerCase();
  if (!contentType.includes('image/png')) {
    const message = Buffer.from(response.data).toString('utf8').slice(0, 300);
    throw new Error(`A rota Welcome não retornou PNG (${response.status}): ${message}`);
  }
  const image = Buffer.from(response.data);
  if (!image.length) throw new Error('A prévia Welcome retornou uma imagem vazia.');
  return image;
}

module.exports = { WELCOME_PREVIEW_URL, createWelcomePreview };
