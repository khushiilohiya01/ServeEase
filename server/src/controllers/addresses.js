import { ApiError } from '../catalogue.js';
import { withTransaction } from '../db.js';
import { checkId } from '../middleware/checkId.js';
import { signInError } from '../middleware/requireAuth.js';
import { addAddress, deleteAddress, listAddresses, updateAddress } from '../queries/addresses.js';
import { findUser, lockUser } from '../queries/users.js';

const notFound = () => new ApiError('Address not found', 404);

export function addressesController({ pool }) {
  // One change at a time for each user, so two at once can't leave no default or fail
  const changeAddresses = (userId, change) => withTransaction(pool, async (connection) => {
    if (!(await lockUser(connection, userId))) throw signInError(); // the account was deleted
    return change(connection);
  });

  async function list(req, res) {
    const addresses = await listAddresses(pool, req.userId);
    if (!addresses.length && !(await findUser(pool, req.userId))) throw signInError(); // the account was deleted
    res.json({ data: addresses });
  }

  async function create(req, res) {
    const address = await changeAddresses(req.userId, (connection) => addAddress(connection, req.userId, req.valid.body));
    res.status(201).json({ data: address });
  }

  async function update(req, res) {
    const address = await changeAddresses(req.userId, (connection) =>
      updateAddress(connection, req.userId, req.params.id, req.valid.body));
    if (!address) throw notFound();
    res.json({ data: address });
  }

  async function remove(req, res) {
    const isDeleted = await changeAddresses(req.userId, (connection) => deleteAddress(connection, req.userId, req.params.id));
    if (!isDeleted) throw notFound();
    res.json({ data: null });
  }

  return { checkId: checkId(notFound), list, create, update, remove };
}
