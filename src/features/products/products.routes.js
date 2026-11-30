const express = require('express');
const router = express.Router();
const { getProducts, getProductById } = require('./products.controller');

// GET /api/products - Paginated list of products
router.get('/', getProducts);

// GET /api/products/:id - Single product by ID (_id or pid)
router.get('/:id', getProductById);

module.exports = router;
