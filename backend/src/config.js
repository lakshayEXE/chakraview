const fs = require('fs');
const path = require('path');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8'));

if (process.env.IOT_ENDPOINT) config.iotEndpoint = process.env.IOT_ENDPOINT;
if (process.env.PORT) config.port = Number(process.env.PORT);
if (process.env.ML_URL) config.ml.url = process.env.ML_URL;
if (process.env.MOCK) config.mock = ['1', 'true'].includes(process.env.MOCK);

module.exports = config;
