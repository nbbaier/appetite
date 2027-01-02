import debounce from "lodash.debounce";
import { ListPlus, Plus, ShoppingCart } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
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
import { useTableChanges } from "../hooks/useTableChanges";

import {
  clearCache,
  getFromCache,
  type PantryAttempt,
  setToCache,
  shoppingListService,
} from "../lib/database";
import { handleApiError, logError } from "../lib/errorUtils";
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
  const [listItems, setListItems] = useState<ShoppingListItem[]>([]);
  const { ingredients: userIngredients, applySavedIngredient } = usePantry();
  const recipePicker = useRecipePicker();
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [showAddForm, setShowAddForm] = useState(false);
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
    if (!selectedList) {
      return;
    }

    try {
      const items = await shoppingListService.getListItems(selectedList.id);
      setListItems(items);
      setItemsFailed(false);
    } catch (error) {
      console.error("Error loading shopping list items:", error);
      setItemsFailed(true);
      // Do not show another list's items under this one.
      setListItems((items) =>
        items.filter((item) => item.shopping_list_id === selectedList.id)
      );
    }
  }, [selectedList]);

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
        is_purchased: false,
        notes: itemFormData.notes,
      };

      if (editingItem) {
        await shoppingListService.updateItem(editingItem.id, itemData);
      } else {
        await shoppingListService.createItem({ ...itemData, id: getItemId() });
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

  const addPurchaseToPantry = async (
    userId: string,
    item: ShoppingListItem
  ) => {
    const attempts = pantryAttemptsRef.current;
    const attempt = attempts.get(item.id) ?? {};
    attempts.set(item.id, attempt);
    try {
      const saved = await shoppingListService.addToPantryFromShopping(
        userId,
        item.name,
        item.quantity,
        item.unit,
        item.category,
        attempt
      );
      attempts.delete(item.id);
      applySavedIngredient(saved);
    } catch (error) {
      // Take the mark off again, so that marking it once more adds it.
      try {
        await shoppingListService.togglePurchased(item.id, false);
        showSaveError(`Could not add ${item.name} to your pantry`, error);
      } catch {
        showSaveError(
          `${item.name} is marked as bought, but is not in your pantry`,
          error
        );
      }
    }
  };

  const togglePurchased = async (itemId: string, isPurchased: boolean) => {
    try {
      const updatedItem = await shoppingListService.togglePurchased(
        itemId,
        !isPurchased
      );

      // If item was just marked as purchased, add it to pantry
      if (!isPurchased && user) {
        await addPurchaseToPantry(user.id, updatedItem);
      }

      await loadListItems();
    } catch (error) {
      showSaveError("Could not update the item", error);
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-center sm:text-left">
          <h1 className="text-balance font-bold text-secondary-900 text-xl sm:text-2xl">
            Shopping Lists
          </h1>
          <p className="text-pretty text-secondary-600 text-sm sm:text-base">
            Plan your grocery trips and track purchases
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            className="flex items-center justify-center space-x-2 text-sm sm:text-base"
            onClick={() => setShowListForm(true)}
            variant="outline"
          >
            <ListPlus className="size-4" />
            <span>New List</span>
          </Button>
          <Button
            className="flex items-center justify-center space-x-2 text-sm sm:text-base"
            disabled={!selectedList}
            onClick={() => setShowAddForm(true)}
          >
            <Plus className="size-4" />
            <span>Add Item</span>
          </Button>
        </div>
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
            onAddItem={() => setShowAddForm(true)}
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
                      onClick={() => setShowAddForm(true)}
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
