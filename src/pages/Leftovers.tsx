import {
  AlertTriangle,
  Calendar,
  ChefHat,
  Clock,
  Package,
  Plus,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { LeftoverCard } from "../components/leftovers/LeftoverCard";
import { LeftoverForm } from "../components/leftovers/LeftoverForm";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { LoadError } from "../components/ui/load-error";
import { useAuth } from "../contexts/AuthContext";
import { useNotification } from "../contexts/NotificationContext";
import { useSettings } from "../contexts/SettingsContext";
import { useDraftIds } from "../hooks/useDraftIds";
import { leftoverService } from "../lib/database";
import { daysUntil } from "../lib/dates";
import { handleApiError } from "../lib/errorUtils";
import { checkExpiringItems } from "../lib/notificationService";
import type { Leftover } from "../types";

const NOTIF_ICON_COLOR: Record<string, string> = {
  expired: "text-red-600",
  critical: "text-orange-600",
  warning: "text-yellow-600",
};

export function Leftovers() {
  const { user } = useAuth();
  const [leftovers, setLeftovers] = useState<Leftover[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingLeftover, setEditingLeftover] = useState<Leftover | null>(null);
  const [saving, setSaving] = useState(false);
  const getLeftoverId = useDraftIds(showAddForm && !editingLeftover);
  const { settings } = useSettings();
  const [loadFailed, setLoadFailed] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [leftoverToDelete, setLeftoverToDelete] = useState<string | null>(null);
  const { notify } = useNotification();

  const loadLeftovers = useCallback(async () => {
    if (!user) {
      return;
    }

    try {
      setLoading(true);
      const data = await leftoverService.getAll(user.id);
      setLeftovers(data);
      setLoadFailed(false);
    } catch (error) {
      console.error("Error loading leftovers:", error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadLeftovers();
    }
  }, [user, loadLeftovers]);

  // Notification integration
  useEffect(() => {
    if (!user || loading || !leftovers.length || !settings) {
      return;
    }
    checkExpiringItems({
      ingredients: [],
      leftovers,
      criticalDays: settings.expiration_threshold_days,
      warningDays: Math.max(settings.expiration_threshold_days + 4, 7),
      notificationEnabled: settings.notification_enabled,
      onNotify: ({ description, notificationType, message }) => {
        notify(message, {
          description,
          duration: 8000,
          icon: (
            <AlertTriangle
              className={`size-5 ${NOTIF_ICON_COLOR[notificationType] ?? "text-yellow-600"}`}
            />
          ),
        });
      },
    });
  }, [user, loading, leftovers, settings, notify]);

  const showSaveError = (message: string, error: unknown) => {
    console.error(message, error);
    notify(message, { type: "error", description: handleApiError(error) });
  };

  const handleSubmit = async (
    data: Omit<Leftover, "id" | "created_at" | "updated_at">
  ) => {
    try {
      setSaving(true);
      if (editingLeftover) {
        await leftoverService.update(editingLeftover.id, data);
      } else {
        await leftoverService.create({ ...data, id: getLeftoverId() });
      }
      await loadLeftovers();
      resetForm();
    } catch (error) {
      showSaveError(
        editingLeftover
          ? "Could not update the leftover"
          : "Could not add the leftover",
        error
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClick = (id: string) => {
    setLeftoverToDelete(id);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!leftoverToDelete) {
      return;
    }

    try {
      await leftoverService.delete(leftoverToDelete);
      await loadLeftovers();
    } catch (error) {
      showSaveError("Could not delete the leftover", error);
    } finally {
      setDeleteDialogOpen(false);
      setLeftoverToDelete(null);
    }
  };

  const resetForm = () => {
    setShowAddForm(false);
    setEditingLeftover(null);
  };

  const startEdit = (leftover: Leftover) => {
    setEditingLeftover(leftover);
    setShowAddForm(true);
  };

  const getDaysUntilExpiration = (expirationDate: string | undefined) => {
    if (!expirationDate) {
      return null;
    }
    return daysUntil(expirationDate);
  };

  const filteredLeftovers = leftovers.filter((leftover) =>
    leftover.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Categorize leftovers by expiration status
  const expiredLeftovers = filteredLeftovers.filter((leftover) => {
    const days = getDaysUntilExpiration(leftover.expiration_date);
    return days !== null && days < 0;
  });

  const expiringSoonLeftovers = filteredLeftovers.filter((leftover) => {
    const days = getDaysUntilExpiration(leftover.expiration_date);
    return days !== null && days >= 0 && days <= 2;
  });

  const freshLeftovers = filteredLeftovers.filter((leftover) => {
    const days = getDaysUntilExpiration(leftover.expiration_date);
    return days === null || days > 2;
  });

  const totalExpiring = expiredLeftovers.length + expiringSoonLeftovers.length;

  if (loading) {
    return (
      <div
        aria-label="Loading leftovers"
        className="flex items-center justify-center py-12"
        role="status"
      >
        <div className="size-8 animate-spin rounded-full border-primary border-b-2" />
      </div>
    );
  }

  // Without this the page would say "No leftovers yet".
  if (loadFailed && leftovers.length === 0) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <h1 className="text-center font-bold text-secondary-900 text-xl sm:text-left sm:text-2xl">
          Leftovers
        </h1>
        <LoadError
          message="Couldn't load your leftovers."
          onRetry={loadLeftovers}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-center sm:text-left">
          <h1 className="text-balance font-bold text-secondary-900 text-xl sm:text-2xl">
            Leftovers
          </h1>
          <p className="text-pretty text-secondary-600 text-sm sm:text-base">
            Track your leftovers and reduce food waste
          </p>
        </div>
        <Button
          className="flex items-center justify-center space-x-2 text-sm sm:text-base"
          onClick={() => setShowAddForm(true)}
        >
          <Plus className="size-4" />
          <span>Add Leftover</span>
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <Package className="size-6 text-primary sm:size-8" />
              </div>
              <div className="ml-3 min-w-0 flex-1 sm:ml-4">
                <p className="truncate font-medium text-secondary-600 text-xs sm:text-sm">
                  Total Leftovers
                </p>
                <p className="font-bold text-lg text-secondary-900 sm:text-2xl">
                  {leftovers.length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card
          className={totalExpiring > 0 ? "border-orange-200 bg-orange-50" : ""}
        >
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <AlertTriangle
                  className={`h-6 w-6 sm:h-8 sm:w-8 ${totalExpiring > 0 ? "text-orange-600" : "text-primary"}`}
                />
              </div>
              <div className="ml-3 min-w-0 flex-1 sm:ml-4">
                <p className="truncate font-medium text-secondary-600 text-xs sm:text-sm">
                  Expiring Soon
                </p>
                <p className="font-bold text-lg text-secondary-900 sm:text-2xl">
                  {totalExpiring}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <ChefHat className="h-6 w-6 text-primary sm:h-8 sm:w-8" />
              </div>
              <div className="ml-3 min-w-0 flex-1 sm:ml-4">
                <p className="truncate font-medium text-secondary-600 text-xs sm:text-sm">
                  From Recipes
                </p>
                <p className="font-bold text-lg text-secondary-900 sm:text-2xl">
                  {leftovers.filter((l) => l.source_recipe_id).length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 transform text-secondary-400" />
        <Input
          className="pl-10 text-sm sm:text-base"
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search leftovers..."
          value={searchTerm}
        />
      </div>

      {/* Add/Edit Form */}
      {showAddForm && (
        <Card>
          <CardHeader className="pb-3 sm:pb-6">
            <CardTitle className="text-lg sm:text-xl">
              {editingLeftover ? "Edit Leftover" : "Add New Leftover"}
            </CardTitle>
            <CardDescription>
              Track your leftovers to reduce food waste and plan meals
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LeftoverForm
              leftover={editingLeftover || undefined}
              loading={saving}
              onCancel={resetForm}
              onSubmit={handleSubmit}
            />
          </CardContent>
        </Card>
      )}

      {loadFailed && (
        <LoadError
          message="Couldn't load your leftovers."
          onRetry={loadLeftovers}
        />
      )}

      {/* Leftovers Display */}
      {filteredLeftovers.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center sm:py-12">
            <Package className="mx-auto mb-4 h-10 w-10 text-secondary-400 sm:h-12 sm:w-12" />
            <h3 className="mb-2 font-medium text-base text-secondary-900 sm:text-lg">
              {searchTerm ? "No leftovers found" : "No leftovers yet"}
            </h3>
            <p className="mb-4 px-4 text-secondary-600 text-sm sm:text-base">
              {searchTerm
                ? "Try adjusting your search criteria"
                : "Start tracking your leftovers to reduce food waste"}
            </p>
            {!searchTerm && (
              <Button
                className="text-sm sm:text-base"
                onClick={() => setShowAddForm(true)}
              >
                Add Your First Leftover
              </Button>
            )}
          </CardContent>
        </Card>
      )}
      {filteredLeftovers.length > 0 && (
        <div className="space-y-6">
          {/* Expired Leftovers */}
          {expiredLeftovers.length > 0 && (
            <div>
              <h2 className="mb-3 flex items-center font-semibold text-lg text-red-900">
                <AlertTriangle className="mr-2 h-5 w-5" />
                Expired ({expiredLeftovers.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                {expiredLeftovers.map((leftover) => (
                  <LeftoverCard
                    key={leftover.id}
                    leftover={leftover}
                    onDelete={handleDeleteClick}
                    onEdit={startEdit}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Expiring Soon */}
          {expiringSoonLeftovers.length > 0 && (
            <div>
              <h2 className="mb-3 flex items-center font-semibold text-lg text-orange-900">
                <Clock className="mr-2 h-5 w-5" />
                Expiring Soon ({expiringSoonLeftovers.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                {expiringSoonLeftovers.map((leftover) => (
                  <LeftoverCard
                    key={leftover.id}
                    leftover={leftover}
                    onDelete={handleDeleteClick}
                    onEdit={startEdit}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Fresh Leftovers */}
          {freshLeftovers.length > 0 && (
            <div>
              <h2 className="mb-3 flex items-center font-semibold text-lg text-secondary-900">
                <Calendar className="mr-2 h-5 w-5" />
                Fresh ({freshLeftovers.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                {freshLeftovers.map((leftover) => (
                  <LeftoverCard
                    key={leftover.id}
                    leftover={leftover}
                    onDelete={handleDeleteClick}
                    onEdit={startEdit}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <AlertDialog onOpenChange={setDeleteDialogOpen} open={deleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Leftover</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this leftover? This action cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteConfirm}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
