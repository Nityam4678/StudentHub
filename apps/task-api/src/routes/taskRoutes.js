const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');

function createTaskRouter(Task) {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const tasks = await Task.find().sort({ createdAt: -1 });
      res.json({ success: true, message: 'Tasks retrieved', data: tasks });
    })
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const task = await Task.findById(req.params.id);
      if (!task) {
        const error = new Error('Task not found');
        error.status = 404;
        throw error;
      }
      res.json({ success: true, message: 'Task retrieved', data: task });
    })
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const task = await Task.create(req.body);
      res.status(201).json({ success: true, message: 'Task created', data: task });
    })
  );

  router.put(
    '/:id',
    asyncHandler(async (req, res) => {
      const task = await Task.findByIdAndUpdate(req.params.id, req.body, {
        new: true,
        runValidators: true
      });
      if (!task) {
        const error = new Error('Task not found');
        error.status = 404;
        throw error;
      }
      res.json({ success: true, message: 'Task updated', data: task });
    })
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const task = await Task.findByIdAndDelete(req.params.id);
      if (!task) {
        const error = new Error('Task not found');
        error.status = 404;
        throw error;
      }
      res.json({ success: true, message: 'Task deleted', data: task });
    })
  );

  return router;
}

module.exports = createTaskRouter;
