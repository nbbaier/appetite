import debounce from "lodash.debounce";
import { ListPlus, Plus, ShoppingCart } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { PageBar } from "../components/layout/PageBar";
import { AddEditItemForm } from "../components/shopping/AddEditItemForm";
import { AddFromRecipeModal } from "../components/shopping/AddFromRecipeModal";
import { CreateListForm } from "../components/shopping/CreateListForm";
import { EmptyState } from "../components/shopping/EmptyState";
import { ListHeaderWithStats } from "../components/shopping/ListHeaderWithStats";
import { SearchAndFilterBar } from "../components/shopping/SearchAndFilterBar";
import { ShoppingListItems } from "../components/shopping/ShoppingListItems";
import { ShoppingListsTabs } from "../components/shopping/ShoppingListsTabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { LoadError } from "../components/ui/load-error";
import { useAuth } from "../contexts/AuthContext";
import { useNotification } from "../contexts/NotificationContext";
import { usePantry } from "../contexts/PantryContext";
import { useDraftIds } from "../hooks/useDraftIds";
import { useRecipePicker } from "../hooks/useRecipePicker";
import { useRevealForm } from "../hooks/useRevealForm";
import { useTableChanges } from "../hooks/useTableChanges";

import {
  clearCache,
  getFromCache,
  ingredientService,
  type PantryAttempt,
  setToCache,
  shoppingListService,
} from "../lib/database";
import { handleApiError, logError } from "../lib/errorUtils";
import { recentPurchases } from "../lib/recentPurchases";
import type { ShoppingList, ShoppingListItem } from "../types";

const CATEGORIES = [
  "Produce",
  "Meat & Seafood",
  "Dairy & Eggs",
  "Pantry",
  "Frozen",
  "Bakery",
  "Beverages",
  "Other",
];

const UNITS = [
  "g",
  "kg",
  "ml",
  "l",
  "cups",
  "tbsp",
  "tsp",
  "pieces",
  "cans",
  "bottles",
];

// Add Zod schema for item form validation
const ItemFormSchema = z.object({
  name: z.string().min(1, "Item name is required."),
  quantity: z
    .string()
    .refine((val) => !Number.isNaN(Number(val)) && Number(val) > 0, {
      message: "Quantity must be a positive number.",
    }),
  unit: z.string().min(1, "Unit is required."),
  category: z.string().min(1, "Category is required."),
  notes: z.string().optional(),
});

const ITEMS_PER_PAGE = 12;

export function Shopping() {
  const { user } = useAuth();
  const { notify } = useNotification();
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [selectedList, setSelectedList] = useState<ShoppingList | null>(null);
  const [savedItems, setListItems] = useState<ShoppingListItem[]>([]);
  const [unsavedTicks, setUnsavedTicks] = useState<
    ReadonlyMap<string, { isPurchased: boolean }>
  >(new Map());
  const listItems = useMemo(
    () =>
      savedItems.map((item) => {
        const tick = unsavedTicks.get(item.id);
        return tick ? { ...item, is_purchased: tick.isPurchased } : item;
      }),
    [savedItems, unsavedTicks]
  );
  // By item, the last of its ticks that is being saved
  const savingTicksRef = useRef(new Map<string, Promise<void>>());
  const pantryQueueRef = useRef(Promise.resolve());
  // Goes up with every load and every tick. An answer from before the last of
  // them is for another list, or misses a tick, and is not used.
  const loadIdRef = useRef(0);
  // For after a wait, in which the user may have opened another list
  const loadListItemsRef = useRef<() => Promise<void>>(async () => undefined);
  const {
    ingredients: userIngredients,
    applyDeletedIngredient,
    applySavedIngredient,
  } = usePantry();
  const recipePicker = useRecipePicker();
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [showAddForm, setShowAddForm] = useState(false);
  const { formRef, revealForm } = useRevealForm();
  const [showListForm, setShowListForm] = useState(false);
  const [showRecipeModal, setShowRecipeModal] = useState(false);
  const [addingFromRecipe, setAddingFromRecipe] = useState(false);
  const [editingItem, setEditingItem] = useState<ShoppingListItem | null>(null);
  const getListId = useDraftIds(showListForm);
  const getItemId = useDraftIds(
    showAddForm && !editingItem && selectedList?.id
  );
  const getRecipeItemId = useDraftIds(showRecipeModal);
  // By shopping list item
  const pantryAttemptsRef = useRef(new Map<string, PantryAttempt>());
  const [listsFailed, setListsFailed] = useState(false);
  const [itemsFailed, setItemsFailed] = useState(false);
  const [deleteListDialogOpen, setDeleteListDialogOpen] = useState(false);
  const [listToDelete, setListToDelete] = useState<string | null>(null);
  const [visibleItemsCount, setVisibleItemsCount] = useState(ITEMS_PER_PAGE);

  const [listFormData, setListFormData] = useState({
    name: "",
    description: "",
  });

  const [itemFormData, setItemFormData] = useState({
    name: "",
    quantity: "1",
    unit: "pieces",
    category: "Other",
    notes: "",
  });

  const debouncedSetSearchTerm = useRef(
    debounce((value: string) => setSearchTerm(value), 300)
  ).current;

  const showSaveError = (message: string, error: unknown) => {
    console.error(message, error);
    notify(message, { type: "error", description: handleApiError(error) });
  };

  const loadData = useCallback(async () => {
    if (!user) {
      return;
    }
    setLoading(true);
    try {
      // Caching for shopping lists
      let lists = getFromCache<ShoppingList[]>(`shoppingLists_${user.id}`);
      if (!lists) {
        lists = await shoppingListService.getAllLists(user.id);
        setToCache(`shoppingLists_${user.id}`, lists);
      }
      setShoppingLists(lists);
      setListsFailed(false);
    } catch (error) {
      console.error("Error loading shopping lists:", error);
      setListsFailed(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  const openRecipeModal = () => {
    setShowRecipeModal(true);
    recipePicker.load();
  };

  const loadListItems = useCallback(async () => {
    loadIdRef.current += 1;
    const loadId = loadIdRef.current;
    if (!selectedList) {
      return;
    }

    try {
      const items = await shoppingListService.getListItems(selectedList.id);
      if (loadId !== loadIdRef.current) {
        return;
      }
      setListItems(items);
      setItemsFailed(false);
    } catch (error) {
      console.error("Error loading shopping list items:", error);
      if (loadId !== loadIdRef.current) {
        return;
      }
      setItemsFailed(true);
      // Do not show another list's items under this one.
      setListItems((items) =>
        items.filter((item) => item.shopping_list_id === selectedList.id)
      );
    }
  }, [selectedList]);

  useEffect(() => {
    loadListItemsRef.current = loadListItems;
  }, [loadListItems]);

  useEffect(() => {
    if (user) {
      loadData();
    }
  }, [user, loadData]);

  useEffect(() => {
    if (selectedList) {
      setVisibleItemsCount(ITEMS_PER_PAGE);
      loadListItems();
      return;
    }

    setListItems([]);
  }, [selectedList, loadListItems]);

  useEffect(
    () => () => {
      debouncedSetSearchTerm.cancel();
    },
    [debouncedSetSearchTerm]
  );

  // Leaves `loading` alone, so that the lists stay on screen.
  const refreshLists = useCallback(async () => {
    if (!user) {
      return;
    }
    try {
      const lists = await shoppingListService.getAllLists(user.id);
      setToCache(`shoppingLists_${user.id}`, lists);
      setShoppingLists(lists);
      setListsFailed(false);
    } catch (error) {
      logError(error, "Shopping.refreshLists");
    }
  }, [user]);

  useTableChanges({
    table: "shopping_lists",
    column: "user_id",
    value: user?.id,
    onChange: refreshLists,
  });
  useTableChanges({
    table: "shopping_list_items",
    column: "shopping_list_id",
    value: selectedList?.id,
    onChange: loadListItems,
  });

  // Restore last selected list from localStorage on mount
  useEffect(() => {
    if (shoppingLists.length === 0) {
      setSelectedList(null);
      return;
    }

    setSelectedList((current) => {
      if (current) {
        const matchedCurrent = shoppingLists.find(
          (list) => list.id === current.id
        );
        if (matchedCurrent) {
          return matchedCurrent;
        }
      }

      const lastListId = localStorage.getItem("lastSelectedShoppingListId");
      if (lastListId) {
        const lastSelected = shoppingLists.find(
          (list) => list.id === lastListId
        );
        if (lastSelected) {
          return lastSelected;
        }
      }

      return shoppingLists[0];
    });
  }, [shoppingLists]);

  // Save selected list id to localStorage
  useEffect(() => {
    if (selectedList) {
      localStorage.setItem("lastSelectedShoppingListId", selectedList.id);
    }
  }, [selectedList]);

  const createList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      return;
    }
    try {
      const newList = await shoppingListService.createList({
        id: getListId(),
        user_id: user.id,
        name: listFormData.name,
        description: listFormData.description,
      });
      clearCache(`shoppingLists_${user.id}`);
      // A live update can have added it already.
      setShoppingLists((previousLists) => [
        newList,
        ...previousLists.filter((list) => list.id !== newList.id),
      ]);
      setSelectedList(newList);
      resetListForm();
    } catch (error) {
      showSaveError("Could not create the list", error);
    }
  };

  const handleDeleteListClick = (listId: string) => {
    setListToDelete(listId);
    setDeleteListDialogOpen(true);
  };

  const handleDeleteListConfirm = async () => {
    if (!listToDelete) {
      return;
    }

    try {
      await shoppingListService.deleteList(listToDelete);
      const updatedLists = shoppingLists.filter(
        (list) => list.id !== listToDelete
      );
      if (user) {
        clearCache(`shoppingLists_${user.id}`);
      }
      setShoppingLists(updatedLists);

      if (selectedList?.id === listToDelete) {
        setSelectedList(updatedLists[0] || null);
      }
    } catch (error) {
      showSaveError("Could not delete the list", error);
    } finally {
      setDeleteListDialogOpen(false);
      setListToDelete(null);
    }
  };

  const createItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedList) {
      return;
    }

    // Zod validation
    const result = ItemFormSchema.safeParse(itemFormData);
    if (!result.success) {
      toast.error(result.error.issues[0].message);
      return;
    }

    try {
      const itemData = {
        shopping_list_id: selectedList.id,
        name: itemFormData.name,
        quantity: Number.parseFloat(itemFormData.quantity) || 1,
        unit: itemFormData.unit,
        category: itemFormData.category,
        notes: itemFormData.notes,
      };

      if (editingItem) {
        // Leaves the tick alone: it may have been set since the form opened.
        await shoppingListService.updateItem(editingItem.id, itemData);
      } else {
        await shoppingListService.createItem({
          ...itemData,
          id: getItemId(),
          is_purchased: false,
        });
      }

      await loadListItems();
      resetItemForm();
    } catch (error) {
      showSaveError(
        editingItem ? "Could not update the item" : "Could not add the item",
        error
      );
    }
  };

  const deleteItem = async (itemId: string) => {
    try {
      await shoppingListService.deleteItem(itemId);
      await loadListItems();
    } catch (error) {
      showSaveError("Could not delete the item", error);
    }
  };

  const showSavedItem = (saved: ShoppingListItem) =>
    setListItems((items) =>
      items.map((item) => (item.id === saved.id ? saved : item))
    );

  const addPurchaseToPantry = async (
    userId: string,
    item: ShoppingListItem
  ) => {
    try {
      const added = await shoppingListService.addToPantryFromShopping(
        userId,
        item.name,
        item.quantity,
        item.unit,
        item.category,
        { attempts: pantryAttemptsRef.current, purchaseId: item.id }
      );
      recentPurchases.add(item.id, added.purchase);
      applySavedIngredient(added.ingredient);
    } catch (error) {
      // Take the mark off again, so that marking it once more adds it.
      try {
        showSavedItem(
          await shoppingListService.togglePurchased(item.id, false)
        );
        showSaveError(`Could not add ${item.name} to your pantry`, error);
      } catch {
        showSaveError(
          `${item.name} is marked as bought, but is not in your pantry`,
          error
        );
      }
    }
  };

  const takePurchaseBack = async (itemId: string) => {
    const purchase = recentPurchases.claim(itemId);
    if (!purchase) {
      return;
    }
    try {
      if (purchase.isTakenBack) {
        return;
      }
      const result = await ingredientService.takeBackPurchase(purchase, () =>
        recentPurchases.update(itemId, purchase, true)
      );
      if (result.kind === "updated") {
        applySavedIngredient(result.ingredient);
      } else if (result.kind === "deleted") {
        applyDeletedIngredient(result.ingredientId);
      } else {
        notify("Check the amount in your pantry", {
          type: "warning",
          description:
            "This ingredient has changed since you ticked the item, so the app cannot tell how much to take out.",
        });
      }
    } finally {
      // Kept until the item is unticked too, in case that fails
      recentPurchases.update(itemId, purchase, false);
    }
  };

  // One after another: two purchases can change the same ingredient, and each
  // has to start from the amount that the one before it left.
  const queueForPantry = (change: () => Promise<void>) => {
    const changing = pantryQueueRef.current.then(change);
    pantryQueueRef.current = changing.catch(() => undefined);
    return changing;
  };

  const saveTick = async (itemId: string, isPurchased: boolean) => {
    // First, so that the item stays ticked if this fails
    if (!isPurchased) {
      await queueForPantry(() => takePurchaseBack(itemId));
    }
    const saved = await shoppingListService.togglePurchased(
      itemId,
      isPurchased
    );
    showSavedItem(saved);
    if (!isPurchased) {
      recentPurchases.remove(itemId);
    } else if (user) {
      await queueForPantry(() => addPurchaseToPantry(user.id, saved));
    }
  };

  // Shows the tick at once and saves it after that.
  const togglePurchased = async (itemId: string, wasPurchased: boolean) => {
    const isPurchased = !wasPurchased;
    const tick = { isPurchased };
    loadIdRef.current += 1;
    setUnsavedTicks((ticks) => new Map(ticks).set(itemId, tick));
    // An item that is ticked and unticked quickly is saved in that order.
    const before = savingTicksRef.current.get(itemId) ?? Promise.resolve();
    const saving = before.then(() => saveTick(itemId, isPurchased));
    const settled = saving.catch((error) =>
      showSaveError("Could not update the item", error)
    );
    savingTicksRef.current.set(itemId, settled);
    await settled;
    if (savingTicksRef.current.get(itemId) === settled) {
      savingTicksRef.current.delete(itemId);
    }
    // Unless the user has ticked it again
    setUnsavedTicks((ticks) => {
      if (ticks.get(itemId) !== tick) {
        return ticks;
      }
      const others = new Map(ticks);
      others.delete(itemId);
      return others;
    });
    if (savingTicksRef.current.size === 0) {
      await loadListItemsRef.current();
    }
  };

  const addFromRecipe = async (recipeId: string) => {
    if (!selectedList) {
      return;
    }

    setAddingFromRecipe(true);
    try {
      await shoppingListService.createFromRecipe(
        selectedList.id,
        recipeId,
        userIngredients,
        getRecipeItemId
      );
      await loadListItems();
      setShowRecipeModal(false);
    } catch (error) {
      showSaveError("Could not add the recipe's ingredients", error);
    } finally {
      setAddingFromRecipe(false);
    }
  };

  const openAddForm = () => {
    if (editingItem) {
      resetItemForm();
    }
    setShowAddForm(true);
    revealForm();
  };

  const resetListForm = () => {
    setListFormData({ name: "", description: "" });
    setShowListForm(false);
  };

  const resetItemForm = () => {
    setItemFormData({
      name: "",
      quantity: "1",
      unit: "pieces",
      category: "Other",
      notes: "",
    });
    setShowAddForm(false);
    setEditingItem(null);
  };

  const startEditItem = (item: ShoppingListItem) => {
    setEditingItem(item);
    setItemFormData({
      name: item.name,
      quantity: item.quantity.toString(),
      unit: item.unit,
      category: item.category,
      notes: item.notes || "",
    });
    setShowAddForm(true);
    revealForm();
  };

  const handleSelectList = useCallback((list: ShoppingList) => {
    setVisibleItemsCount(ITEMS_PER_PAGE);
    setSelectedList(list);
  }, []);

  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setVisibleItemsCount(ITEMS_PER_PAGE);
      debouncedSetSearchTerm(event.target.value);
    },
    [debouncedSetSearchTerm]
  );

  const handleCategoryChange = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      setVisibleItemsCount(ITEMS_PER_PAGE);
      setSelectedCategory(event.target.value);
    },
    []
  );

  const filteredItems = useMemo(
    () =>
      listItems.filter((item) => {
        const matchesSearch = item.name
          .toLowerCase()
          .includes(searchTerm.toLowerCase());
        const matchesCategory =
          selectedCategory === "All" || item.category === selectedCategory;
        return matchesSearch && matchesCategory;
      }),
    [listItems, searchTerm, selectedCategory]
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleItemsCount),
    [filteredItems, visibleItemsCount]
  );

  const categoryCounts = useMemo(
    () =>
      CATEGORIES.reduce(
        (acc, category) => {
          acc[category] = listItems.filter(
            (item) => item.category === category
          ).length;
          return acc;
        },
        {} as Record<string, number>
      ),
    [listItems]
  );

  const hasMoreVisibleItems = visibleItems.length < filteredItems.length;

  const purchasedCount = listItems.filter((item) => item.is_purchased).length;
  const totalCount = listItems.length;

  if (loading) {
    return (
      <div
        aria-label="Loading shopping lists"
        className="flex items-center justify-center py-12"
        role="status"
      >
        <div className="size-8 animate-spin rounded-full border-primary border-b-2" />
      </div>
    );
  }

  // Without this the page would say "No shopping lists yet".
  if (listsFailed && shoppingLists.length === 0) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <h1 className="text-center font-bold text-secondary-900 text-xl sm:text-left sm:text-2xl">
          Shopping Lists
        </h1>
        <LoadError
          message="Couldn't load your shopping lists."
          onRetry={loadData}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageBar title="Shopping Lists">
        <Button disabled={!selectedList} onClick={openAddForm}>
          <Plus className="mr-1 size-4" /> Add Item
        </Button>
      </PageBar>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-pretty text-secondary-600 text-sm sm:text-base">
          Plan your grocery trips and track purchases
        </p>
        <Button onClick={() => setShowListForm(true)} variant="outline">
          <ListPlus className="mr-1 size-4" /> New List
        </Button>
      </div>

      {/* Shopping Lists Tabs */}
      {shoppingLists.length > 0 && (
        <ShoppingListsTabs
          onDelete={handleDeleteListClick}
          onSelect={handleSelectList}
          selectedList={selectedList}
          shoppingLists={shoppingLists}
        />
      )}

      {/* Create List Form */}
      <CreateListForm
        formData={listFormData}
        onCancel={resetListForm}
        onSubmit={createList}
        setFormData={setListFormData}
        visible={showListForm}
      />

      {selectedList ? (
        <>
          <ListHeaderWithStats
            onAddFromRecipe={openRecipeModal}
            onAddItem={openAddForm}
            purchasedCount={purchasedCount}
            selectedList={selectedList}
            totalCount={totalCount}
          />

          {/* Search and Filter */}
          <SearchAndFilterBar
            categories={CATEGORIES}
            categoryCounts={categoryCounts}
            onCategoryChange={handleCategoryChange}
            onSearchChange={handleSearchChange}
            searchTerm={searchTerm}
            selectedCategory={selectedCategory}
          />

          {/* Add/Edit Item Form */}
          <AddEditItemForm
            cardRef={formRef}
            categories={CATEGORIES}
            editingItem={editingItem}
            formData={itemFormData}
            onCancel={resetItemForm}
            onSubmit={createItem}
            setFormData={setItemFormData}
            units={UNITS}
            visible={showAddForm}
          />

          {itemsFailed && (
            <LoadError
              message="Couldn't load the items in this list."
              onRetry={loadListItems}
            />
          )}

          {/* Shopping List Items */}
          {filteredItems.length === 0 && !itemsFailed && (
            <EmptyState
              actions={
                !searchTerm && selectedCategory === "All" ? (
                  <>
                    <Button
                      className="text-sm sm:text-base"
                      onClick={openAddForm}
                    >
                      Add Item
                    </Button>
                    <Button
                      className="text-sm sm:text-base"
                      onClick={openRecipeModal}
                      variant="outline"
                    >
                      Add from Recipe
                    </Button>
                  </>
                ) : null
              }
              icon={
                <ShoppingCart className="mx-auto mb-4 size-10 text-secondary-400 sm:size-12" />
              }
              message={
                searchTerm || selectedCategory !== "All"
                  ? "No items found"
                  : "No items in this list"
              }
              subMessage={
                searchTerm || selectedCategory !== "All"
                  ? "Try adjusting your search or filter criteria"
                  : "Add items to start building your shopping list"
              }
            />
          )}
          {filteredItems.length > 0 && (
            <ShoppingListItems
              items={visibleItems}
              onDelete={deleteItem}
              onEdit={startEditItem}
              onTogglePurchased={togglePurchased}
            />
          )}

          {hasMoreVisibleItems && (
            <div className="mt-6 flex justify-center">
              <Button
                onClick={() =>
                  setVisibleItemsCount((current) => current + ITEMS_PER_PAGE)
                }
              >
                Load More
              </Button>
            </div>
          )}
        </>
      ) : (
        <Card>
          <CardContent className="py-8 text-center sm:py-12">
            <ShoppingCart className="mx-auto mb-4 size-10 text-secondary-400 sm:size-12" />
            <h3 className="mb-2 font-medium text-base text-secondary-900 sm:text-lg">
              No shopping lists yet
            </h3>
            <p className="mb-4 px-4 text-secondary-600 text-sm sm:text-base">
              Create your first shopping list to start planning your grocery
              trips
            </p>
            <Button
              className="text-sm sm:text-base"
              onClick={() => setShowListForm(true)}
            >
              Create Your First List
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Add From Recipe Modal */}
      {showRecipeModal && (
        <AddFromRecipeModal
          adding={addingFromRecipe}
          availableRecipes={recipePicker.recipes}
          error={recipePicker.error}
          loading={recipePicker.loading}
          onAddFromRecipe={addFromRecipe}
          onClose={() => setShowRecipeModal(false)}
          onRetry={recipePicker.load}
        />
      )}

      {/* Delete List Confirmation Dialog */}
      <AlertDialog
        onOpenChange={setDeleteListDialogOpen}
        open={deleteListDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Shopping List</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this shopping list? All items in
              the list will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteListConfirm}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
