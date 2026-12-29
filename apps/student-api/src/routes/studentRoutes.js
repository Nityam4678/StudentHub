const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');

function createStudentRouter(Student) {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const students = await Student.find().sort({ createdAt: -1 });
      res.json({ success: true, message: 'Students retrieved', data: students });
    })
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const student = await Student.findById(req.params.id);
      if (!student) {
        const error = new Error('Student not found');
        error.status = 404;
        throw error;
      }
      res.json({ success: true, message: 'Student retrieved', data: student });
    })
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const student = await Student.create(req.body);
      res.status(201).json({ success: true, message: 'Student created', data: student });
    })
  );

  router.put(
    '/:id',
    asyncHandler(async (req, res) => {
      const student = await Student.findByIdAndUpdate(req.params.id, req.body, {
        new: true,
        runValidators: true
      });
      if (!student) {
        const error = new Error('Student not found');
        error.status = 404;
        throw error;
      }
      res.json({ success: true, message: 'Student updated', data: student });
    })
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const student = await Student.findByIdAndDelete(req.params.id);
      if (!student) {
        const error = new Error('Student not found');
        error.status = 404;
        throw error;
      }
      res.json({ success: true, message: 'Student deleted', data: student });
    })
  );

  return router;
}

module.exports = createStudentRouter;
