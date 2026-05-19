module.exports = {
  apps: [{
    name: 'doc-server',
    script: 'server.js',
    instances: 1,
    autorestart: true,
    watch: false,
    env: {
      NODE_ENV: 'production',
      PORT: 3002,
      SITE_TITLE: 'Documentation',
      SITE_SUBTITLE: '',
    },
  }],
};
