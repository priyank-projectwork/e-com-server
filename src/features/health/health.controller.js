/**
 * Health check controller
 */
const getHealth = (req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
};

module.exports = {
  getHealth
};
