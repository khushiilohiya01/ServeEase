import { getService, searchServices } from '../catalogue.js';

export function listServices(req, res) {
  res.json({ data: searchServices(req.valid.query) });
}

export function showService(req, res) {
  res.json({ data: getService(req.params.id) });
}
