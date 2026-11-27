import { QuerySubscription } from './query-subscription';
import { Model } from './model';
import ModelQuery from './query';
import { SortOrder } from '../attributes/sort-order';

export class MutableQuerySubscription<T extends Model> extends QuerySubscription<T> {
  // Nido: the order the thread list chose. It replaces the order of every query this
  // subscription runs, including the ones subclasses build on their own (search, Unread).
  _sortOrders: SortOrder[] | null = null;

  setSortOrders(orders: SortOrder[]) {
    this._sortOrders = orders;
    if (this._query) {
      this.replaceQuery(this._query.clone());
    }
  }

  withSortOrders<Q extends ModelQuery<T> | ModelQuery<T[]>>(query: Q): Q {
    return this._sortOrders ? (query.clone().reorder(this._sortOrders) as Q) : query;
  }

  replaceQuery(nextQuery: ModelQuery<T> | ModelQuery<T[]>) {
    nextQuery = this.withSortOrders(nextQuery);
    if (this._query && this._query.sql() === nextQuery.sql()) {
      return;
    }

    let rangeIsOnlyChange = false;
    if (this._query) {
      rangeIsOnlyChange =
        this._query.clone().offset(0).limit(0).sql() === nextQuery.clone().offset(0).limit(0).sql();
    }

    this.cancelPendingUpdate();

    nextQuery.finalize();
    this._query = nextQuery;
    if (!(this._set && rangeIsOnlyChange)) {
      this._set = null;
    }
    this.update();
  }

  replaceRange = ({ start, end }) => {
    if (!this._query) {
      return;
    }

    const next = this._query.clone().page(start, end);
    if (!next.range().isEqual(this._query.range())) {
      this.replaceQuery(next);
    }
  };
}
