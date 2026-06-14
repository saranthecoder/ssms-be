const Message = require('../models/Message');

// @desc    Get all messages for a batch
// @route   GET /api/chat/:batchId
// @access  Private
const getBatchMessages = async (req, res) => {
  try {
    const messages = await Message.find({ batchId: req.params.batchId })
      .populate('senderId', 'name role profilePicture') // profilePicture if you have it
      .sort('createdAt');
      
    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  getBatchMessages
};
